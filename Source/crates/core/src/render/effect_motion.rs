use serde::Deserialize;
use serde_json::Value;
use std::{fs, path::Path, sync::OnceLock};

#[derive(Deserialize)]
struct Sampling {
    header: String,
    slot: String,
    footer: String,
}

fn wrap(body: &str, slots: &[usize]) -> String {
    if slots.is_empty() {
        return body.to_owned();
    }
    static SOURCE: OnceLock<Sampling> = OnceLock::new();
    let s = SOURCE.get_or_init(|| {
        serde_json::from_str(include_str!(
            "../../../../src/features/preview/ported/motion-sampling.json"
        ))
        .expect("motion sampling shader")
    });
    let mut lines = vec![s.header.clone()];
    for slot in slots {
        lines.push(
            s.slot
                .replace("INPUTN", &format!("INPUT{slot}"))
                .replace("TapN", &format!("Tap{slot}")),
        );
    }
    lines.extend([body.to_owned(), s.footer.clone()]);
    lines.join("\n")
}

pub(super) fn configure(shader: &Path, recipe: &mut Value) -> Result<(), String> {
    let main = fs::read_to_string(shader).map_err(|e| e.to_string())?;
    if main.contains("hostMotionSign") {
        return Ok(());
    }
    let Some(stages) = recipe["passes"].as_array_mut().filter(|p| !p.is_empty()) else {
        return fs::write(shader, wrap(&main, &[1])).map_err(|e| e.to_string());
    };
    let mut scene = Vec::new();
    for stage in stages {
        let mut slots = Vec::new();
        for (i, input) in stage["inputs"].as_array().into_iter().flatten().enumerate() {
            let input = input.as_i64().ok_or("Invalid motion input")?;
            let picture = if input < 0 {
                scene.get((-1 - input) as usize).copied().unwrap_or(false)
            } else {
                input < 2
            };
            if picture {
                slots.push(i + 1);
            }
        }
        scene.push(!slots.is_empty());
        if !slots.is_empty() {
            stage["body"] = wrap(
                stage["body"].as_str().ok_or("Missing motion shader")?,
                &slots,
            )
            .into();
        }
    }
    Ok(())
}
