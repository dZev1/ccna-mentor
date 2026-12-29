use crate::ipv4::{format_ipv4, mask_from_prefix, network_address, Ipv4Cidr};
use crate::rng::{create_rng, Rng};

use super::types::{
    GenerationOptions, SubnetExercise, SubnetExerciseType, SubnetInput, VlsmRequirement,
};

struct Pools {
    prefixes: &'static [u8],
    counts: &'static [u64],
}

fn pools_for(difficulty: u8) -> Pools {
    if difficulty <= 2 {
        Pools {
            prefixes: &[24, 25, 26],
            counts: &[2, 4, 8],
        }
    } else if difficulty == 3 {
        Pools {
            prefixes: &[22, 23, 27, 28, 29],
            counts: &[4, 8, 16],
        }
    } else {
        Pools {
            prefixes: &[18, 19, 20, 21, 29, 30, 31, 32],
            counts: &[8, 16, 32],
        }
    }
}

fn make_network(rng: &mut Rng, prefix: u8) -> Ipv4Cidr {
    const FAMILIES: [(u32, u32); 3] = [(10, 0), (172, 16), (192, 168)];
    let &(class_a, class_b) = rng.pick(&FAMILIES).expect("non-empty families");
    let octet2 = rng.int(0, 256) as u32;
    let octet3 = rng.int(0, 256) as u32;
    let raw = (class_a << 24) | (class_b << 16) | (octet2 << 8) | octet3;
    network_address(Ipv4Cidr {
        address: raw,
        prefix,
    })
    .expect("valid prefix")
}

fn random_mac(rng: &mut Rng) -> String {
    let octets = [
        rng.int(0, 256) as u8,
        rng.int(0, 256) as u8,
        rng.int(0, 256) as u8,
        rng.int(0, 256) as u8,
        rng.int(0, 256) as u8,
        rng.int(0, 256) as u8,
    ];
    format!(
        "{:02x}:{:02x}:{:02x}:{:02x}:{:02x}:{:02x}",
        octets[0], octets[1], octets[2], octets[3], octets[4], octets[5]
    )
}

fn random_cidr_input(rng: &mut Rng, difficulty: u8) -> SubnetInput {
    let prefixes: Vec<u8> = pools_for(difficulty)
        .prefixes
        .iter()
        .copied()
        .filter(|&p| p <= 30)
        .collect();
    let prefix = *rng.pick(&prefixes).expect("non-empty prefixes");
    let network = make_network(rng, prefix);
    let size = 1i64 << (32 - prefix);
    let offset = rng.int(1, (size - 1).max(2));
    let host = network.address.wrapping_add(offset as u32);
    SubnetInput::Cidr {
        cidr: format!("{}/{prefix}", format_ipv4(host)),
    }
}

fn random_split_input(rng: &mut Rng, difficulty: u8) -> SubnetInput {
    let pool = pools_for(difficulty);
    let parent_prefix: u8 = if difficulty <= 2 {
        24
    } else if difficulty == 3 {
        *rng.pick(&[22u8, 24]).expect("non-empty")
    } else {
        *rng.pick(&[20u8, 22]).expect("non-empty")
    };
    let valid_counts: Vec<u64> = pool
        .counts
        .iter()
        .copied()
        .filter(|&c| parent_prefix + (c.trailing_zeros() as u8) <= 30)
        .collect();
    let count = *rng.pick(&valid_counts).expect("non-empty counts");
    let parent = make_network(rng, parent_prefix);
    let index = rng.int(0, count as i64) as usize;
    SubnetInput::Split {
        parent: format!("{}/{parent_prefix}", format_ipv4(parent.address)),
        count,
        index,
    }
}

fn random_routes_input(rng: &mut Rng, difficulty: u8) -> SubnetInput {
    let summary_prefix: u8 = if difficulty <= 2 {
        24
    } else if difficulty == 3 {
        *rng.pick(&[22u8, 21]).expect("non-empty")
    } else {
        *rng.pick(&[18u8, 19]).expect("non-empty")
    };
    let summary = make_network(rng, summary_prefix);
    let splits: u32 = if difficulty <= 2 {
        *rng.pick(&[2u32, 4]).expect("non-empty")
    } else if difficulty >= 4 {
        *rng.pick(&[2u32, 4, 8]).expect("non-empty")
    } else {
        *rng.pick(&[2u32, 4]).expect("non-empty")
    };
    let child_prefix = summary_prefix + splits.trailing_zeros() as u8;
    let child_size = 1u32 << (32 - child_prefix);
    let routes = (0..splits)
        .map(|i| {
            let address = summary.address.wrapping_add(i.wrapping_mul(child_size));
            format!("{}/{child_prefix}", format_ipv4(address))
        })
        .collect();
    SubnetInput::Routes { routes }
}

fn ipv6_prefix_for(difficulty: u8) -> &'static str {
    if difficulty <= 2 {
        "2001:db8::/48"
    } else if difficulty == 3 {
        "2001:db8:1::/48"
    } else {
        "2001:db8:1234:5678::/56"
    }
}

fn vlsm_input(rng: &mut Rng, difficulty: u8) -> SubnetInput {
    let block_prefix: u8 = if difficulty <= 2 {
        *rng.pick(&[24u8, 25]).expect("non-empty")
    } else if difficulty == 3 {
        *rng.pick(&[22u8, 23]).expect("non-empty")
    } else {
        *rng.pick(&[20u8, 21]).expect("non-empty")
    };
    let block = make_network(rng, block_prefix);
    let block_cidr = format_ipv4(block.address);

    let count = rng.int(2, 4) as usize;
    const LABELS: [&str; 4] = ["LAN A", "LAN B", "LAN C", "LAN D"];
    const SIZES: [u64; 7] = [4, 8, 16, 32, 64, 128, 256];
    let total_budget = 1u64 << (32 - block_prefix);
    let mut requirements = Vec::with_capacity(count);
    let mut used = 0u64;

    for label in LABELS.iter().take(count) {
        let remaining_budget = total_budget.saturating_sub(used);
        let candidates: Vec<u64> = SIZES
            .iter()
            .copied()
            .filter(|&size| size <= remaining_budget)
            .collect();
        if candidates.is_empty() {
            break;
        }
        let size = *rng.pick(&candidates).expect("non-empty candidates");
        requirements.push(VlsmRequirement {
            label: (*label).to_string(),
            hosts: size - 2,
        });
        used += size;
    }

    if requirements.is_empty() {
        requirements.push(VlsmRequirement {
            label: "LAN A".to_string(),
            hosts: 4,
        });
    }

    let mut target = 0usize;
    let mut most_hosts: i64 = -1;
    for (index, req) in requirements.iter().enumerate() {
        if (req.hosts as i64) > most_hosts {
            most_hosts = req.hosts as i64;
            target = index;
        }
    }

    SubnetInput::Vlsm {
        block: format!("{block_cidr}/{block_prefix}"),
        requirements,
        target,
    }
}

fn generate_input(kind: SubnetExerciseType, rng: &mut Rng, difficulty: u8) -> SubnetInput {
    match kind {
        SubnetExerciseType::NetworkAddress
        | SubnetExerciseType::BroadcastAddress
        | SubnetExerciseType::FirstUsable
        | SubnetExerciseType::LastUsable
        | SubnetExerciseType::HostCount => random_cidr_input(rng, difficulty),
        SubnetExerciseType::PrefixFromMask => {
            let prefix = *rng.pick(pools_for(difficulty).prefixes).expect("non-empty");
            SubnetInput::Mask {
                mask: format_ipv4(mask_from_prefix(prefix).expect("valid prefix")),
            }
        }
        SubnetExerciseType::MaskFromPrefix | SubnetExerciseType::WildcardFromPrefix => {
            let prefix = *rng.pick(pools_for(difficulty).prefixes).expect("non-empty");
            SubnetInput::Prefix { prefix }
        }
        SubnetExerciseType::SplitEqual => random_split_input(rng, difficulty),
        SubnetExerciseType::Vlsm => vlsm_input(rng, difficulty),
        SubnetExerciseType::Summarize => random_routes_input(rng, difficulty),
        SubnetExerciseType::Ipv6Split64 => SubnetInput::Ipv6Split {
            cidr: ipv6_prefix_for(difficulty).to_string(),
            index: rng.int(0, 64) as u64,
        },
        SubnetExerciseType::Ipv6Eui64 => SubnetInput::Ipv6Eui64 {
            mac: random_mac(rng),
            prefix: ipv6_prefix_for(difficulty).to_string(),
        },
        SubnetExerciseType::Ipv6LinkLocal => SubnetInput::Ipv6LinkLocal {
            mac: random_mac(rng),
        },
    }
}

pub fn render_prompt(kind: SubnetExerciseType, input: &SubnetInput) -> String {
    match (kind, input) {
        (SubnetExerciseType::NetworkAddress, SubnetInput::Cidr { cidr }) => {
            format!("Dada la dirección {cidr}, indica la dirección de red.")
        }
        (SubnetExerciseType::BroadcastAddress, SubnetInput::Cidr { cidr }) => {
            format!("Dada la dirección {cidr}, indica la dirección de broadcast.")
        }
        (SubnetExerciseType::FirstUsable, SubnetInput::Cidr { cidr }) => {
            format!("Dada la dirección {cidr}, indica la primera dirección utilisable.")
        }
        (SubnetExerciseType::LastUsable, SubnetInput::Cidr { cidr }) => {
            format!("Dada la dirección {cidr}, indica la última dirección utilisable.")
        }
        (SubnetExerciseType::HostCount, SubnetInput::Cidr { cidr }) => {
            format!("¿Cuántos hosts utilisables soporta el bloque {cidr}?")
        }
        (SubnetExerciseType::PrefixFromMask, SubnetInput::Mask { mask }) => {
            format!("La máscara de subred es {mask}. ¿Cuál es la longitud de prefijo (slash)?")
        }
        (SubnetExerciseType::MaskFromPrefix, SubnetInput::Prefix { prefix }) => {
            format!("¿Cuál es la máscara de subred para el prefijo /{prefix}?")
        }
        (SubnetExerciseType::WildcardFromPrefix, SubnetInput::Prefix { prefix }) => {
            format!("¿Cuál es la wildcard mask para el prefijo /{prefix}?")
        }
        (
            SubnetExerciseType::SplitEqual,
            SubnetInput::Split {
                parent,
                count,
                index,
            },
        ) => {
            format!(
                "La red {parent} se divide en {count} subredes iguales. Indica la subred {}.",
                index + 1
            )
        }
        (
            SubnetExerciseType::Vlsm,
            SubnetInput::Vlsm {
                block,
                requirements,
                target,
            },
        ) => {
            let table = requirements
                .iter()
                .map(|req| format!("{}: {} hosts", req.label, req.hosts))
                .collect::<Vec<_>>()
                .join("; ");
            let target_label = requirements
                .get(*target)
                .map(|req| req.label.as_str())
                .unwrap_or("undefined");
            format!(
                "Sobre la red {block} se asignan subredes con VLSM (largest-first): {table}. ¿Qué subred recibe {target_label}?"
            )
        }
        (SubnetExerciseType::Summarize, SubnetInput::Routes { routes }) => {
            format!(
                "Estas rutas se resumen en una sola: {}. Indica la ruta resumida.",
                routes.join(", ")
            )
        }
        (SubnetExerciseType::Ipv6Split64, SubnetInput::Ipv6Split { cidr, index }) => {
            format!(
                "El prefijo {cidr} se divide en subredes /64. Indica la subred /64 número {}.",
                index + 1
            )
        }
        (SubnetExerciseType::Ipv6Eui64, SubnetInput::Ipv6Eui64 { mac, prefix }) => {
            format!(
                "Usando EUI-64 sobre la MAC {mac} y el prefijo {prefix}, indica la dirección IPv6 resultante."
            )
        }
        (SubnetExerciseType::Ipv6LinkLocal, SubnetInput::Ipv6LinkLocal { mac }) => {
            format!("Usando EUI-64 sobre la MAC {mac}, indica su dirección link-local (fe80::/10).")
        }
        _ => String::new(),
    }
}

pub fn generate_exercise(options: &GenerationOptions) -> SubnetExercise {
    let mut rng = create_rng(&format!(
        "{}:{}:{}",
        options.seed,
        options.kind.as_str(),
        options.difficulty
    ));
    let input = generate_input(options.kind, &mut rng, options.difficulty);
    let prompt = render_prompt(options.kind, &input);

    SubnetExercise {
        kind: options.kind,
        difficulty: options.difficulty,
        seed: options.seed.clone(),
        input,
        prompt,
    }
}
