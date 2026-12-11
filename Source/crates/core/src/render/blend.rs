//! FFmpeg `blend` expressions for layer blend modes (see `model::blend`).
//! `A` is the layer and `B` what is below it, 0..255 in 8-bit planar RGBA.

fn burn(s: &str, d: &str) -> String {
    format!("if(gte({d},1),1,if(lte({s},0),0,1-min(1,(1-{d})/{s})))")
}
fn dodge(s: &str, d: &str) -> String {
    format!("if(lte({d},0),0,if(gte({s},1),1,min(1,{d}/(1-{s}))))")
}

/// The 0..1 result for a mode, in terms of `s` and `d` expressions.
fn formula(mode: &str, s: &str, d: &str) -> Option<String> {
    Some(match mode {
        "darken" => format!("min({s},{d})"),
        "multiply" => format!("{s}*{d}"),
        "color_burn" => burn(s, d),
        "linear_burn" => format!("max({s}+{d}-1,0)"),
        "lighten" => format!("max({s},{d})"),
        "screen" => format!("{s}+{d}-{s}*{d}"),
        "color_dodge" => dodge(s, d),
        "linear_dodge" => format!("min({s}+{d},1)"),
        "overlay" => format!("if(lt({d},0.5),2*{s}*{d},1-2*(1-{s})*(1-{d}))"),
        "soft_light" => format!(
            "if(lte({s},0.5),{d}-(1-2*{s})*{d}*(1-{d}),{d}+(2*{s}-1)*(if(lte({d},0.25),((16*{d}-12)*{d}+4)*{d},sqrt({d}))-{d}))"
        ),
        "hard_light" => format!("if(lt({s},0.5),2*{s}*{d},1-2*(1-{s})*(1-{d}))"),
        "vivid_light" => {
            let low = format!("(2*{s})");
            let high = format!("(2*({s}-0.5))");
            format!("if(lt({s},0.5),{},{})", burn(&low, d), dodge(&high, d))
        }
        "linear_light" => format!("min(max({d}+2*{s}-1,0),1)"),
        "pin_light" => format!("if(lt({s},0.5),min({d},2*{s}),max({d},2*{s}-1))"),
        "hard_mix" => format!("if(gte({s}+{d},1),1,0)"),
        "difference" => format!("abs({s}-{d})"),
        "exclusion" => format!("{s}+{d}-2*{s}*{d}"),
        "subtract" => format!("max({d}-{s},0)"),
        "divide" => format!("if(lte({s},0),1,min({d}/{s},1))"),
        _ => return None,
    })
}

/// Arguments for `blend` producing the blended colors with the layer's alpha,
/// ready to composite over the backdrop. `None` for Normal or unknown modes.
pub(super) fn filter_args(mode: &str) -> Option<String> {
    let color = formula(mode, "(A/255)", "(B/255)")?;
    let channel = format!("'255*clip({color},0,1)'");
    Some(format!(
        "c0_expr={channel}:c1_expr={channel}:c2_expr={channel}:c3_expr=A"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_listed_mode_except_normal_has_an_expression() {
        for mode in crate::model::BLEND_MODES {
            assert_eq!(filter_args(mode).is_some(), mode != "normal", "{mode}");
        }
        assert!(filter_args("").is_none());
    }
}

/// One layer composited onto the running base in an export filter graph.
pub(super) struct Layer<'a> {
    pub mode: &'a str,
    pub base: &'a str,
    pub layer: &'a str,
    pub output: &'a str,
    /// `overlay` position arguments, such as `x=…:y=…`.
    pub position: &'a str,
    pub canvas: (u32, u32),
    pub rate: &'a str,
    pub duration: f64,
}

/// Filter chains placing `layer` over `base`. Blend modes place the layer on a
/// transparent full-frame canvas, blend its colors with the base, then composite
/// the result with the layer's alpha (including opacity).
pub(super) fn layer_filters(l: &Layer<'_>) -> Vec<String> {
    let Layer {
        base,
        layer,
        output: out,
        position,
        ..
    } = l;
    let Some(args) = filter_args(l.mode) else {
        return vec![format!(
            "[{base}][{layer}]overlay={position}:shortest=1:format=auto[{out}]"
        )];
    };
    let (w, h) = l.canvas;
    vec![
        format!(
            "color=c=black@0:s={w}x{h}:r={}:d={},format=rgba[{out}-canvas]",
            l.rate, l.duration
        ),
        format!("[{out}-canvas][{layer}]overlay={position}:format=auto,format=gbrap[{out}-top]"),
        format!("[{base}]format=gbrap,split=2[{out}-under][{out}-back]"),
        format!("[{out}-top][{out}-back]blend={args}:shortest=1[{out}-blended]"),
        format!("[{out}-under][{out}-blended]overlay=shortest=1:format=auto[{out}]"),
    ]
}

#[cfg(test)]
mod graph_tests {
    use super::*;
    fn layer(mode: &str) -> Vec<String> {
        layer_filters(&Layer {
            mode,
            base: "base",
            layer: "v0",
            output: "o0",
            position: "x=0:y=0",
            canvas: (640, 360),
            rate: "30/1",
            duration: 1.,
        })
    }
    #[test]
    fn normal_layers_overlay_directly_and_blended_layers_composite_with_alpha() {
        assert_eq!(
            layer(""),
            ["[base][v0]overlay=x=0:y=0:shortest=1:format=auto[o0]"]
        );
        let blended = layer("screen");
        assert_eq!(blended.len(), 5);
        assert!(blended[3].contains("blend=c0_expr="));
        assert!(blended[4].ends_with("[o0]"));
    }
}
