//! Evaluates the FFmpeg expressions export builds and writes per-frame values back as short
//! ones. Some filters parse their expressions again for every frame, so text holding a whole
//! animation costs far more than the picture it moves; a table of one interval's values is
//! a fraction of the length and gives the same numbers.
use std::collections::HashMap;

/// Storage registers of `st` and `ld`.
pub(super) type Registers = [f64; 10];

#[derive(Clone, Copy)]
enum Operator {
    Add,
    Subtract,
    Multiply,
    Divide,
    Sequence,
}

enum Node {
    Number(f64),
    Variable(usize),
    Negate(Box<Node>),
    Binary(Operator, Box<Node>, Box<Node>),
    If(Box<[Node; 3]>),
    Store(usize, Box<Node>),
    Load(usize),
    One(fn(f64) -> f64, Box<Node>),
    Two(fn(f64, f64) -> f64, Box<[Node; 2]>),
    Three(fn(f64, f64, f64) -> f64, Box<[Node; 3]>),
}

impl Node {
    fn value(&self, variables: &[f64], registers: &mut Registers) -> f64 {
        match self {
            Node::Number(value) => *value,
            Node::Variable(index) => variables[*index],
            Node::Negate(node) => -node.value(variables, registers),
            Node::Binary(operator, left, right) => {
                let left = left.value(variables, registers);
                let right = right.value(variables, registers);
                match operator {
                    Operator::Add => left + right,
                    Operator::Subtract => left - right,
                    Operator::Multiply => left * right,
                    Operator::Divide => left / right,
                    Operator::Sequence => right,
                }
            }
            Node::If(nodes) => {
                let chosen = if nodes[0].value(variables, registers) != 0. {
                    1
                } else {
                    2
                };
                nodes[chosen].value(variables, registers)
            }
            Node::Store(register, node) => {
                registers[*register] = node.value(variables, registers);
                registers[*register]
            }
            Node::Load(register) => registers[*register],
            Node::One(function, node) => function(node.value(variables, registers)),
            Node::Two(function, nodes) => {
                let [a, b] = nodes.each_ref().map(|n| n.value(variables, registers));
                function(a, b)
            }
            Node::Three(function, nodes) => {
                let [a, b, c] = nodes.each_ref().map(|n| n.value(variables, registers));
                function(a, b, c)
            }
        }
    }
}

/// A parsed expression over the variables named when it was parsed.
pub(super) struct Expression(Node);

impl Expression {
    pub(super) fn parse(text: &str, variables: &[&str]) -> Result<Self, String> {
        let mut parser = Parser {
            text: text.as_bytes(),
            at: 0,
            variables: variables
                .iter()
                .enumerate()
                .map(|(index, name)| (*name, index))
                .collect(),
        };
        let node = parser.sequence()?;
        if parser.at < parser.text.len() {
            return Err(parser.error());
        }
        Ok(Self(node))
    }

    /// The value for `variables` (in parse order), leaving stored values in `registers`.
    pub(super) fn value(&self, variables: &[f64], registers: &mut Registers) -> f64 {
        self.0.value(variables, registers)
    }
}

struct Parser<'a> {
    text: &'a [u8],
    at: usize,
    variables: HashMap<&'a str, usize>,
}

impl<'a> Parser<'a> {
    fn error(&self) -> String {
        let rest = &self.text[self.at.min(self.text.len())..];
        let rest = String::from_utf8_lossy(&rest[..rest.len().min(40)]);
        format!("Cannot evaluate an animation near \"{rest}\".")
    }

    fn take(&mut self, symbol: u8) -> bool {
        let found = self.text.get(self.at) == Some(&symbol);
        self.at += usize::from(found);
        found
    }

    fn expect(&mut self, symbol: u8) -> Result<(), String> {
        if self.take(symbol) {
            Ok(())
        } else {
            Err(self.error())
        }
    }

    fn sequence(&mut self) -> Result<Node, String> {
        let mut node = self.sum()?;
        while self.take(b';') {
            node = Node::Binary(Operator::Sequence, node.into(), self.sum()?.into());
        }
        Ok(node)
    }

    fn sum(&mut self) -> Result<Node, String> {
        let mut node = self.product()?;
        loop {
            let operator = if self.take(b'+') {
                Operator::Add
            } else if self.take(b'-') {
                Operator::Subtract
            } else {
                return Ok(node);
            };
            node = Node::Binary(operator, node.into(), self.product()?.into());
        }
    }

    fn product(&mut self) -> Result<Node, String> {
        let mut node = self.factor()?;
        loop {
            let operator = if self.take(b'*') {
                Operator::Multiply
            } else if self.take(b'/') {
                Operator::Divide
            } else {
                return Ok(node);
            };
            node = Node::Binary(operator, node.into(), self.factor()?.into());
        }
    }

    fn factor(&mut self) -> Result<Node, String> {
        if self.take(b'-') {
            return Ok(Node::Negate(self.factor()?.into()));
        }
        if self.take(b'(') {
            let node = self.sequence()?;
            self.expect(b')')?;
            return Ok(node);
        }
        match self.text.get(self.at) {
            Some(c) if c.is_ascii_digit() || *c == b'.' => self.number(),
            Some(c) if c.is_ascii_alphabetic() => self.name(),
            _ => Err(self.error()),
        }
    }

    fn span(&mut self, accept: impl Fn(u8) -> bool) -> &'a str {
        let start = self.at;
        while self.text.get(self.at).is_some_and(|c| accept(*c)) {
            self.at += 1;
        }
        std::str::from_utf8(&self.text[start..self.at]).unwrap_or_default()
    }

    fn number(&mut self) -> Result<Node, String> {
        self.span(|c| c.is_ascii_digit() || c == b'.')
            .parse()
            .map(Node::Number)
            .map_err(|_| self.error())
    }

    fn name(&mut self) -> Result<Node, String> {
        let name = self.span(|c| c.is_ascii_alphanumeric() || c == b'_');
        if !self.take(b'(') {
            return match self.variables.get(name) {
                Some(index) => Ok(Node::Variable(*index)),
                None if name == "PI" => Ok(Node::Number(std::f64::consts::PI)),
                None => Err(self.error()),
            };
        }
        let mut arguments = vec![self.sequence()?];
        while self.take(b',') {
            arguments.push(self.sequence()?);
        }
        self.expect(b')')?;
        call(name, arguments).ok_or_else(|| self.error())
    }
}

/// The node for FFmpeg's function `name`, or `None` when export never writes it.
fn call(name: &str, arguments: Vec<Node>) -> Option<Node> {
    if let "st" | "ld" = name {
        return register(name, arguments);
    }
    match arguments.len() {
        1 => {
            let function: fn(f64) -> f64 = match name {
                "abs" => f64::abs,
                "ceil" => f64::ceil,
                "cos" => f64::cos,
                "floor" => f64::floor,
                "round" => f64::round,
                "sin" => f64::sin,
                "sqrt" => f64::sqrt,
                _ => return None,
            };
            Some(Node::One(function, arguments.into_iter().next()?.into()))
        }
        2 => {
            let function: fn(f64, f64) -> f64 = match name {
                "gt" => |a, b| f64::from(a > b),
                "gte" => |a, b| f64::from(a >= b),
                "hypot" => f64::hypot,
                "lt" => |a, b| f64::from(a < b),
                "lte" => |a, b| f64::from(a <= b),
                "max" => f64::max,
                "min" => f64::min,
                "mod" => |a, b| a - (a / b).floor() * b,
                "pow" => f64::powf,
                _ => return None,
            };
            let nodes: Box<[Node; 2]> = arguments.try_into().ok()?;
            Some(Node::Two(function, nodes))
        }
        3 => {
            let nodes: Box<[Node; 3]> = arguments.try_into().ok()?;
            match name {
                "if" => Some(Node::If(nodes)),
                "between" => Some(Node::Three(|v, a, b| f64::from(v >= a && v <= b), nodes)),
                "clip" => Some(Node::Three(|v, a, b| v.max(a).min(b), nodes)),
                _ => None,
            }
        }
        _ => None,
    }
}

fn register(name: &str, arguments: Vec<Node>) -> Option<Node> {
    let mut arguments = arguments.into_iter();
    let Node::Number(index) = arguments.next()? else {
        return None;
    };
    let index = index as usize;
    if index >= Registers::default().len() {
        return None;
    }
    match (name, arguments.next()) {
        ("st", Some(value)) => Some(Node::Store(index, value.into())),
        ("ld", None) => Some(Node::Load(index)),
        _ => None,
    }
}

/// A run of frames whose values lie on one line.
struct Run {
    first: usize,
    last: usize,
}

/// Expression giving `values[n]` when `variable` is `first + n`, within `tolerance`.
pub(super) fn table(values: &[f64], variable: &str, first: i64, tolerance: f64) -> String {
    let runs = runs(values, tolerance);
    if runs.is_empty() {
        return "0".into();
    }
    tree(values, &runs, variable, first)
}

/// Splits `values` into straight runs: each grows while the line from its first value to
/// its latest one passes within `tolerance` of everything between.
fn runs(values: &[f64], tolerance: f64) -> Vec<Run> {
    let mut runs = vec![];
    let mut first = 0;
    while first < values.len() {
        let (mut low, mut high) = (f64::NEG_INFINITY, f64::INFINITY);
        let mut last = first;
        for (index, value) in values.iter().enumerate().skip(first + 1) {
            let distance = (index - first) as f64;
            let change = value - values[first];
            if (low..=high).contains(&(change / distance)) {
                last = index;
            }
            low = low.max((change - tolerance) / distance);
            high = high.min((change + tolerance) / distance);
            if low > high {
                break;
            }
        }
        runs.push(Run { first, last });
        first = last + 1;
    }
    runs
}

/// Balanced comparisons, so evaluating a frame visits only a few runs.
fn tree(values: &[f64], runs: &[Run], variable: &str, first: i64) -> String {
    if let [run] = runs {
        return line(values, run, variable, first);
    }
    let (left, right) = runs.split_at(runs.len() / 2);
    format!(
        "if(lte({variable},{}),{},{})",
        first + left[left.len() - 1].last as i64,
        tree(values, left, variable, first),
        tree(values, right, variable, first)
    )
}

fn line(values: &[f64], run: &Run, variable: &str, first: i64) -> String {
    let start = values[run.first];
    let length = run.last - run.first;
    let slope = (values[run.last] - start) / length.max(1) as f64;
    if slope == 0. {
        return short(start, 4);
    }
    format!(
        "{}+({})*({variable}-{})",
        short(start, 4),
        short(slope, 8),
        first + run.first as i64
    )
}

/// `value` with at most `digits` decimals and no trailing zeros.
fn short(value: f64, digits: usize) -> String {
    let text = format!("{value:.digits$}");
    let text = text.trim_end_matches('0').trim_end_matches('.');
    if text == "-0" {
        "0".into()
    } else {
        text.into()
    }
}

#[cfg(test)]
#[path = "expression_tests.rs"]
mod tests;
