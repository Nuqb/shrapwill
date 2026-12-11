use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PuppetRig {
    pub preset: PuppetMotion,
    pub amount: f64,
    pub period: f64,
    pub pins: Vec<PuppetPin>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum PuppetMotion {
    Sway,
    Bob,
    Local,
    Pose,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PuppetPin {
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub joint: Option<String>,
    pub x: f64,
    pub y: f64,
    pub radius: f64,
    pub travel: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local: Option<LocalMotion>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent: Option<usize>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub keys: Vec<PinKey>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cycle: Option<PinCycle>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cutout: Option<PinCutout>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PinCutout {
    pub points: Vec<[f64; 2]>,
    pub pivot: [f64; 2],
    pub angle: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum PinCycle {
    Nod,
    Hold,
    Sway,
    Bob,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct PinKey {
    pub time: f64,
    pub dx: f64,
    pub dy: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LocalMotion {
    pub radius: [f64; 2],
    pub offset: [f64; 2],
    pub nod: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotation: Option<f64>,
}

impl LocalMotion {
    pub fn nod_degrees(&self) -> f64 {
        if self.nod {
            self.rotation.unwrap_or(-22.)
        } else {
            0.
        }
    }
}

impl PuppetRig {
    pub fn active(&self) -> bool {
        if self.preset == PuppetMotion::Pose {
            return self.pins.iter().any(|p| {
                p.cycle != Some(PinCycle::Hold)
                    && (!p.keys.is_empty() || p.cycle.is_some() || p.local.is_some())
            });
        }
        self.amount > 0.
            && self.pins.iter().any(|p| {
                p.travel != 0.
                    && (self.preset != PuppetMotion::Local
                        || p.local
                            .as_ref()
                            .is_some_and(|m| m.offset != [0., 0.] || m.nod_degrees() != 0.))
            })
    }
    pub fn valid(&self) -> bool {
        (0.0..=1.).contains(&self.amount)
            && (0.4..=10.).contains(&self.period)
            && self.pins.len() <= 32
            && self.pins.iter().filter(|p| p.cutout.is_some()).count() <= 1
            && self.pins.iter().enumerate().all(|(i, p)| {
                !p.label.is_empty()
                    && p.joint
                        .as_ref()
                        .is_none_or(|name| !name.is_empty() && name.len() <= 64)
                    && (p.cycle != Some(PinCycle::Nod) || p.cutout.is_some())
                    && p.cutout.as_ref().is_none_or(|c| {
                        self.preset == PuppetMotion::Pose
                            && (3..=48).contains(&c.points.len())
                            && (-35.0..=35.).contains(&c.angle)
                            && c.points
                                .iter()
                                .chain(std::iter::once(&c.pivot))
                                .flatten()
                                .all(|v| (0.0..=1.0).contains(v))
                    })
                    && p.parent.is_none_or(|a| a != i && a < self.pins.len())
                    && p.keys.len() <= 256
                    && p.keys.iter().all(|k| {
                        k.time.is_finite()
                            && k.time >= 0.
                            && (-1.0..=1.).contains(&k.dx)
                            && (-1.0..=1.).contains(&k.dy)
                    })
                    && p.keys.windows(2).all(|k| k[0].time < k[1].time)
                    && p.label.len() <= 64
                    && (0.0..=1.).contains(&p.x)
                    && (0.0..=1.).contains(&p.y)
                    && (0.04..=1.5).contains(&p.radius)
                    && (-1.0..=1.).contains(&p.travel)
                    && p.local.as_ref().is_none_or(|m| {
                        m.radius.iter().all(|r| (0.001..=1.).contains(r))
                            && m.rotation.is_none_or(|v| (-35.0..=35.).contains(&v))
                            && m.offset.iter().all(|d| (-1.0..=1.).contains(d))
                    })
            })
    }
}
