pub fn format_acl_addr(addr: &str, wildcard: &str) -> String {
    if addr == "0.0.0.0" && wildcard == "255.255.255.255" {
        return "any".to_string();
    }
    if wildcard == "0.0.0.0" {
        return format!("host {addr}");
    }
    format!("{addr} {wildcard}")
}
