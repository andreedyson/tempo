use serde::Serialize;

#[derive(Debug, Clone, Copy, Serialize)]
pub struct Currency {
    pub code: &'static str,
    pub symbol: &'static str,
    pub decimals: u32,
    pub group: char,
    pub point: char,
}

const fn c(code: &'static str, symbol: &'static str, decimals: u32, group: char, point: char) -> Currency {
    Currency { code, symbol, decimals, group, point }
}

pub const CURRENCIES: &[Currency] = &[
    c("USD", "$", 2, ',', '.'),
    c("IDR", "Rp", 0, '.', ','),
    c("EUR", "€", 2, ',', '.'),
    c("GBP", "£", 2, ',', '.'),
    c("SGD", "S$", 2, ',', '.'),
    c("MYR", "RM", 2, ',', '.'),
    c("AUD", "A$", 2, ',', '.'),
    c("JPY", "¥", 0, ',', '.'),
];

pub fn find(code: &str) -> Option<&'static Currency> {
    CURRENCIES.iter().find(|c| c.code == code)
}

/// "$20.00", "Rp350.000"
pub fn format(amount: i64, code: &str) -> String {
    let Some(cur) = find(code) else { return format!("{amount} {code}") };
    let unit = 10_i64.pow(cur.decimals);
    let whole = (amount / unit).to_string();
    let mut out = String::from(cur.symbol);
    for (i, digit) in whole.chars().enumerate() {
        if i > 0 && (whole.len() - i).is_multiple_of(3) {
            out.push(cur.group);
        }
        out.push(digit);
    }
    if cur.decimals > 0 {
        out.push(cur.point);
        out.push_str(&format!("{:0w$}", amount % unit, w = cur.decimals as usize));
    }
    out
}
