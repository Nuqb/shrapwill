use super::*;

pub(super) struct CopiedTrack {
    id: String,
    kind: String,
    clips: Vec<Clip>,
}

impl CopiedTrack {
    fn fits(&self, destination: &Track) -> bool {
        self.kind == destination.kind
            || (self.kind != "audio"
                && destination.kind != "audio"
                && self.clips.iter().all(|clip| clip.title.is_some()))
    }
}

struct PastePlacement<'a> {
    source_fps: &'a FrameRate,
    destination_fps: &'a FrameRate,
    origin: i64,
    frame: i64,
    links: std::collections::HashMap<String, String>,
}

impl PastePlacement<'_> {
    fn copy(&mut self, original: &Clip) -> Result<Clip, String> {
        let mut clip = original.clone();
        project_format::convert_clip(&mut clip, self.source_fps, self.destination_fps)?;
        if let Some(title) = &mut clip.title {
            title.image_path = None;
        }
        clip.id = id();
        clip.start = self
            .frame
            .checked_add(clip.start - self.origin)
            .ok_or("Paste position is too large.")?;
        clip.link = original
            .link
            .as_ref()
            .map(|link| self.links.entry(link.clone()).or_insert_with(id).clone());
        Ok(clip)
    }
}

impl Editor {
    pub fn can_paste(&self) -> bool {
        !self.clipboard.is_empty()
    }
    pub fn copy_clips(&mut self, ids: &[String]) -> Result<(), String> {
        let selected = linked_ids(&self.project, ids);
        let clips = self
            .project
            .tracks
            .iter()
            .filter_map(|t| {
                let clips: Vec<_> = t
                    .clips
                    .iter()
                    .filter(|c| selected.contains(&c.id))
                    .cloned()
                    .collect();
                (!clips.is_empty()).then(|| CopiedTrack {
                    id: t.id.clone(),
                    kind: t.kind.clone(),
                    clips,
                })
            })
            .collect::<Vec<_>>();
        if clips.is_empty() {
            return Err("Select a clip to copy.".into());
        }
        self.clipboard = clips;
        self.clipboard_fps = self.project.fps.clone();
        Ok(())
    }
    fn paste_source(&self, target: &str) -> Result<&str, String> {
        let destination = self
            .project
            .tracks
            .iter()
            .find(|t| t.id == target)
            .ok_or("The selected track no longer exists.")?;
        // Keep other copied lanes, including linked audio or picture, on their own tracks.
        self.clipboard
            .iter()
            .find(|t| t.id == target)
            .or_else(|| self.clipboard.iter().find(|t| t.fits(destination)))
            .map(|t| t.id.as_str())
            .ok_or_else(|| "The copied clips cannot be pasted on the selected track.".into())
    }

    pub fn paste_clips(&mut self, frame: i64) -> Result<Vec<String>, String> {
        self.paste_on_track(frame, None)
    }

    fn paste_on_track(&mut self, frame: i64, target: Option<&str>) -> Result<Vec<String>, String> {
        if self.clipboard.is_empty() {
            return Err("Copy or cut some clips first.".into());
        }
        let mut p = self.project.clone();
        let origin = self
            .clipboard
            .iter()
            .flat_map(|t| &t.clips)
            .map(|c| c.start)
            .min()
            .unwrap_or(0);
        let mut placement = PastePlacement {
            source_fps: &self.clipboard_fps,
            destination_fps: &p.fps,
            origin: project_format::convert_frame(origin, &self.clipboard_fps, &p.fps)?,
            frame: frame.max(0),
            links: Default::default(),
        };
        let mut added = vec![];
        let redirect = target
            .map(|id| self.paste_source(id).map(|source| (source, id)))
            .transpose()?;
        for track in &self.clipboard {
            let track_id = redirect
                .filter(|(source, _)| *source == track.id)
                .map_or(track.id.as_str(), |(_, target)| target);
            let destination = p
                .tracks
                .iter_mut()
                .find(|t| t.id == track_id)
                .ok_or("The copied track no longer exists.")?;
            if destination.locked {
                return Err("Unlock the destination tracks before pasting.".into());
            }
            for original in &track.clips {
                let c = placement.copy(original)?;
                added.push(c.id.clone());
                destination.clips.push(c);
            }
        }
        if p.magnetic_timeline && main_timing(&p) != main_timing(&self.project) {
            p.validate()?;
            insert_main_clips(&mut p, &added)?;
            close_main_gaps(&mut p)?;
        }
        if p.auto_ripple {
            timeline_rules::ripple_insert(&self.project, &mut p)?;
        }
        connected::follow_main_track(&self.project, &mut p)?;
        self.commit(p)?;
        Ok(added)
    }
    pub fn clipboard_action(
        &mut self,
        direction: &str,
        ids: &[String],
        frame: i64,
        target_track: Option<&str>,
    ) -> Result<Vec<String>, String> {
        match direction {
            "copy" => {
                self.copy_clips(ids)?;
                Ok(ids.to_vec())
            }
            "cut" => {
                let all = linked_ids(&self.project, ids);
                ensure_unlocked(&self.project, &all)?;
                self.copy_clips(ids)?;
                self.apply(Edit::Delete {
                    ids: ids.to_vec(),
                    ripple: false,
                })?;
                Ok(vec![])
            }
            "paste" => self.paste_on_track(frame, target_track),
            "duplicate" => {
                self.copy_clips(ids)?;
                let end = self
                    .clipboard
                    .iter()
                    .flat_map(|t| &t.clips)
                    .map(|c| c.start + c.duration)
                    .max()
                    .unwrap_or(frame);
                self.paste_clips(end)
            }
            _ => Err("Unknown clipboard action.".into()),
        }
    }
}
