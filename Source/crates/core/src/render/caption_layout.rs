/// Wrap generated captions inside safe margins in both portrait and landscape.
/// Keep the editable transcript unchanged for subtitle export.
pub(super) fn wrap(lines: Vec<String>, width: f64, size: f64, spacing: f64) -> Vec<String> {
    let mut result = Vec::new();
    for line in lines {
        wrap_line(&line, width, size, spacing, &mut result);
    }
    result
}

fn wrap_line(text: &str, width: f64, size: f64, spacing: f64, result: &mut Vec<String>) {
    let mut line = String::new();
    let mut used = 0.;
    let advance = |character: char| {
        let em = if character.is_whitespace() {
            0.35
        } else if character.is_ascii() {
            0.65
        } else {
            1.
        };
        (size * em + spacing).max(1.)
    };
    for word in text.split_whitespace() {
        let word_width = word.chars().map(advance).sum::<f64>();
        if !line.is_empty() && used + advance(' ') + word_width > width {
            result.push(std::mem::take(&mut line));
            used = 0.;
        }
        if !line.is_empty() {
            line.push(' ');
            used += advance(' ');
        }
        for character in word.chars() {
            let next = advance(character);
            if !line.is_empty() && used + next > width {
                result.push(std::mem::take(&mut line));
                used = 0.;
            }
            line.push(character);
            used += next;
        }
    }
    result.push(line);
}
