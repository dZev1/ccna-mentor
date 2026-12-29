use thiserror::Error;

use crate::ipv4::{
    broadcast_address, format_cidr as format_cidr_v4, format_ipv4, format_mask, format_wildcard,
    host_range, network_address, parse_cidr as parse_cidr_v4, parse_mask, prefix_from_mask,
    split_into_equal, summarize, usable_addresses, vlsm, HostCountOptions, HostRequirement,
    Ipv4Error,
};
use crate::ipv6::{
    eui64_from_mac, format_cidr as format_cidr_v6, format_ipv6, link_local_from_mac,
    network_address as network_address_v6, parse_cidr as parse_cidr_v6, subnet_at_index, Ipv6Error,
};

use super::types::{SolveResult, SubnetExerciseType, SubnetInput, VlsmRequirement};

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum SubnetError {
    #[error(transparent)]
    Ipv4(#[from] Ipv4Error),
    #[error(transparent)]
    Ipv6(#[from] Ipv6Error),
    #[error("mismatched subnet input for exercise type \"{0}\"")]
    MismatchedInput(&'static str),
    #[error("{0}")]
    InvalidExercise(String),
}

fn parse_requirements(requirements: &[VlsmRequirement]) -> Vec<HostRequirement> {
    requirements
        .iter()
        .enumerate()
        .map(|(index, req)| HostRequirement {
            id: if req.label.is_empty() {
                format!("lan{}", index + 1)
            } else {
                req.label.clone()
            },
            hosts: req.hosts,
        })
        .collect()
}

pub fn solve(kind: SubnetExerciseType, input: &SubnetInput) -> Result<SolveResult, SubnetError> {
    match (kind, input) {
        (SubnetExerciseType::NetworkAddress, SubnetInput::Cidr { cidr }) => {
            let parsed = parse_cidr_v4(cidr)?;
            Ok(SolveResult {
                answer: format_ipv4(network_address(parsed)?.address),
                explanation: "Red = dirección AND máscara. Los bits de host se ponen en 0."
                    .to_string(),
            })
        }

        (SubnetExerciseType::BroadcastAddress, SubnetInput::Cidr { cidr }) => {
            let parsed = parse_cidr_v4(cidr)?;
            Ok(SolveResult {
                answer: format_ipv4(broadcast_address(parsed)?.address),
                explanation: "Broadcast = dirección OR ~máscara. Todos los bits de host en 1."
                    .to_string(),
            })
        }

        (SubnetExerciseType::FirstUsable, SubnetInput::Cidr { cidr }) => {
            let parsed = parse_cidr_v4(cidr)?;
            let range = host_range(parsed, HostCountOptions::default())?;
            let host_bits = 32 - parsed.prefix;
            let note = match host_bits {
                0 => " /32 es una dirección única: es la propia dirección.",
                1 => " /31 usa RFC 3021: las dos direcciones son utilisables, no se descarta red ni broadcast.",
                _ => " Se descarta la dirección de red.",
            };
            Ok(SolveResult {
                answer: format_ipv4(range.first),
                explanation: format!("La primera dirección utilisable es red + 1.{note}"),
            })
        }

        (SubnetExerciseType::LastUsable, SubnetInput::Cidr { cidr }) => {
            let parsed = parse_cidr_v4(cidr)?;
            let range = host_range(parsed, HostCountOptions::default())?;
            let host_bits = 32 - parsed.prefix;
            let note = match host_bits {
                0 => " /32 es una dirección única: es la propia dirección.",
                1 => " /31 usa RFC 3021: las dos direcciones son utilisables.",
                _ => " Se descarta la dirección de broadcast.",
            };
            Ok(SolveResult {
                answer: format_ipv4(range.last),
                explanation: format!("La última dirección utilisable es broadcast − 1.{note}"),
            })
        }

        (SubnetExerciseType::HostCount, SubnetInput::Cidr { cidr }) => {
            let parsed = parse_cidr_v4(cidr)?;
            let count = usable_addresses(parsed, HostCountOptions::default())?;
            let host_bits = 32 - parsed.prefix;
            let note = match host_bits {
                0 => " /32 cuenta una única dirección.".to_string(),
                1 => " /31 usa RFC 3021: los dos hosts se cuentan.".to_string(),
                _ => format!(" 2^{host_bits} − 2 tras descontar red y broadcast."),
            };
            Ok(SolveResult {
                answer: count.to_string(),
                explanation: format!("Hosts utilisables = {count}.{note}"),
            })
        }

        (SubnetExerciseType::PrefixFromMask, SubnetInput::Mask { mask }) => {
            let prefix_val = prefix_from_mask(parse_mask(mask)?)?;
            Ok(SolveResult {
                answer: format!("/{prefix_val}"),
                explanation: format!(
                    "Contás los 1 de la máscara en binario: la máscara {mask} tiene {prefix_val} bits de red consecutivos."
                ),
            })
        }

        (SubnetExerciseType::MaskFromPrefix, SubnetInput::Prefix { prefix }) => Ok(SolveResult {
            answer: format_mask(*prefix)?,
            explanation: "/n deja n bits en 1 y el resto en 0, agrupados en octetos.".to_string(),
        }),

        (SubnetExerciseType::WildcardFromPrefix, SubnetInput::Prefix { prefix }) => {
            Ok(SolveResult {
                answer: format_wildcard(*prefix)?,
                explanation: "Wildcard = ~máscara. Es la inversión bit a bit de la subnet mask."
                    .to_string(),
            })
        }

        (
            SubnetExerciseType::SplitEqual,
            SubnetInput::Split {
                parent,
                count,
                index,
            },
        ) => {
            let blocks = split_into_equal(parse_cidr_v4(parent)?, *count)?;
            let Some(&block) = blocks.get(*index) else {
                return Err(SubnetError::InvalidExercise(format!(
                    "split-equal: index {index} is out of range for {count} subnets"
                )));
            };
            Ok(SolveResult {
                answer: format_cidr_v4(block)?,
                explanation: format!(
                    "Se prestan {} bits sobre {parent}: nace el prefijo /{} y cada subred avanza el mismo bloque de direcciones.",
                    count.trailing_zeros(),
                    block.prefix
                ),
            })
        }

        (
            SubnetExerciseType::Vlsm,
            SubnetInput::Vlsm {
                block,
                requirements,
                target,
            },
        ) => {
            let Some(target_req) = requirements.get(*target) else {
                return Err(SubnetError::InvalidExercise(format!(
                    "vlsm: target {target} is out of range"
                )));
            };
            let target_id = if target_req.label.is_empty() {
                format!("lan{}", target + 1)
            } else {
                target_req.label.clone()
            };
            let result = vlsm(
                parse_cidr_v4(block)?,
                &parse_requirements(requirements),
                HostCountOptions::default(),
            )?;
            let Some(allocation) = result.allocations.iter().find(|a| a.id == target_id) else {
                return Err(SubnetError::InvalidExercise(format!(
                    "vlsm: target {target} is out of range"
                )));
            };
            Ok(SolveResult {
                answer: format_cidr_v4(allocation.cidr)?,
                explanation: format!(
                    "Largest-first: {} hosts necesitan /{} (2^{} = {} direcciones), y la primera subred candidata de tamaño adecuado se asigna a \"{}\".",
                    allocation.hosts,
                    allocation.cidr.prefix,
                    32 - allocation.cidr.prefix,
                    allocation.total,
                    allocation.id
                ),
            })
        }

        (SubnetExerciseType::Summarize, SubnetInput::Routes { routes }) => {
            let parsed_routes = routes
                .iter()
                .map(|r| parse_cidr_v4(r))
                .collect::<Result<Vec<_>, _>>()?;
            let summarized = summarize(&parsed_routes)?;
            if summarized.len() != 1 {
                return Err(SubnetError::InvalidExercise(format!(
                    "summarize: {} no se puede resumir en una sola ruta",
                    routes.join(", ")
                )));
            }
            Ok(SolveResult {
                answer: format_cidr_v4(summarized[0])?,
                explanation:
                    "Se busca el prefijo común más largo: mismo sufijo de red y el resto de los bits en 0."
                        .to_string(),
            })
        }

        (SubnetExerciseType::Ipv6Split64, SubnetInput::Ipv6Split { cidr, index }) => {
            let block6 = subnet_at_index(parse_cidr_v6(cidr)?, *index)?;
            Ok(SolveResult {
                answer: format_cidr_v6(block6)?,
                explanation: format!(
                    "Un /64 por subred: cada una avanza 2^64 direcciones sobre el prefijo {cidr}."
                ),
            })
        }

        (SubnetExerciseType::Ipv6Eui64, SubnetInput::Ipv6Eui64 { mac, prefix }) => {
            let target = parse_cidr_v6(prefix)?;
            let network = network_address_v6(target)?.address;
            let iid = eui64_from_mac(mac)?;
            let address = network | u128::from(iid);
            Ok(SolveResult {
                answer: format_ipv6(address),
                explanation: format!(
                    "EUI-64: se inserta 0xff 0xfe en la mitad de la MAC {mac} y se invierte el bit U/L del primer octeto."
                ),
            })
        }

        (SubnetExerciseType::Ipv6LinkLocal, SubnetInput::Ipv6LinkLocal { mac }) => {
            Ok(SolveResult {
                answer: link_local_from_mac(mac)?,
                explanation: format!(
                    "El IID viene del EUI-64 de la MAC {mac}; link-local usa el prefijo fe80::/10."
                ),
            })
        }

        _ => Err(SubnetError::MismatchedInput(kind.as_str())),
    }
}
