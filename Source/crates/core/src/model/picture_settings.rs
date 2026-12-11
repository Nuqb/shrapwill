use super::ColorGrade;

impl super::Properties {
    pub fn vertical_scale(&self) -> f64 {
        self.scale_y.unwrap_or(self.scale * self.video.height_scale)
    }

    pub fn transform_on_canvas(&self) -> bool {
        self.animated() || self.anchor_x != 0. || self.anchor_y != 0.
    }

    /// True when the picture changes over time (motion presets or keyframes).
    pub fn animated(&self) -> bool {
        self.animation.is_some()
            || self
                .keyframes
                .as_ref()
                .is_some_and(|k| k.has_picture_keys())
    }
    pub fn effective_picture(&self) -> Self {
        let mut p = self.clone();
        if !self.video.transform_enabled {
            p.x = 0.;
            p.y = 0.;
            p.scale = 1.;
            p.scale_y = None;
            p.anchor_x = 0.;
            p.anchor_y = 0.;
            p.corner_radius = 0.;
            p.video.path_curve = false;
            p.video.motion_blur_enabled = false;
            p.rotation = 0.;
            p.video.flip_horizontal = false;
            p.video.flip_vertical = false;
            p.video.height_scale = 1.;
            if let Some(keys) = &mut p.keyframes {
                keys.x.clear();
                keys.y.clear();
                keys.scale.clear();
                keys.scale_y.clear();
                keys.anchor_x.clear();
                keys.anchor_y.clear();
                keys.rotation.clear();
                keys.corner_radius.clear();
                keys.motion_blur.clear();
                keys.shutter_phase.clear();
                keys.shutter_samples.clear();
            }
        }
        if !self.video.compositing_enabled {
            p.opacity = 1.;
            p.blend_mode.clear();
            if let Some(keys) = &mut p.keyframes {
                keys.opacity.clear();
            }
        }
        if !self.grade.enabled("LUT") {
            p.original_filter.clear();
        }
        if !self.grade.enabled("Color") {
            p.warmth = 0.;
            p.tint = 0.;
            p.saturation = 1.;
            p.grade.vibrance = 0.;
        }
        if !self.grade.enabled("Light") {
            p.brightness = 0.;
            p.contrast = 1.;
            p.grade.exposure = 0.;
            p.grade.highlights = 0.;
            p.grade.shadows = 0.;
            p.grade.whites = 0.;
            p.grade.blacks = 0.;
        }
        if !self.grade.enabled("Adjust") {
            p.grade.sharpen = 0.;
            p.sepia = 0.;
            p.invert = 0.;
            p.posterize = 0.;
        }
        if !self.grade.enabled("Vignette") {
            p.vignette = 0.;
            p.grade.vignette_settings = ColorGrade::default().vignette_settings;
        }
        if !self.grade.enabled("HSL") {
            p.grade.hsl = [[0.; 3]; 8];
        }
        if !self.grade.enabled("Curves") {
            p.grade.curves = ColorGrade::default().curves;
        }
        if !self.grade.enabled("Hue/Saturation Curves") {
            p.grade.secondary_curves = [[0.5; 5]; 6];
        }
        if !self.grade.enabled("Color Wheels") {
            p.grade.wheels = [[0.; 3]; 3];
        }
        if !self.grade.enabled("HDR Color Wheel") {
            p.grade.hdr_wheels = [[0.; 3]; 7];
        }
        p
    }
}

impl super::Clip {
    /// An effect layer applies its original effect to everything below it. It has
    /// no media or title of its own.
    pub fn is_effect_layer(&self) -> bool {
        self.media_id.is_none()
            && self.title.is_none()
            && !(self.props.original_effect.is_empty() && self.props.original_filter.is_empty())
    }
}
