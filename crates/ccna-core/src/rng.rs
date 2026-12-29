use thiserror::Error;

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum RngError {
    #[error("pick() requires a non-empty slice")]
    EmptyPool,
    #[error("sample({count}) exceeds the pool size ({pool_size})")]
    SampleCountExceedsPool { count: usize, pool_size: usize },
}

/// Deterministic PRNG matching `packages/shared/src/rng/index.ts` bit-for-bit:
/// UTF-16 `xmur3` seed hashing feeding a `mulberry32` generator.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rng {
    state: u32,
}

fn xmur3(seed: &str) -> u32 {
    let units: Vec<u16> = seed.encode_utf16().collect();
    let mut h: u32 = 1_779_033_703u32 ^ (units.len() as u32);
    for unit in units {
        h = (h ^ u32::from(unit)).wrapping_mul(3_432_918_353);
        h = h.rotate_left(13);
    }
    h = (h ^ (h >> 16)).wrapping_mul(2_246_822_507);
    h = (h ^ (h >> 13)).wrapping_mul(3_266_489_909);
    h ^ (h >> 16)
}

impl Rng {
    pub fn new(seed: &str) -> Self {
        Self { state: xmur3(seed) }
    }

    #[allow(clippy::should_implement_trait)]
    pub fn next(&mut self) -> f64 {
        self.state = self.state.wrapping_add(0x6d2b_79f5);
        let mut t = self.state;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }

    pub fn int(&mut self, min_inclusive: i64, max_exclusive: i64) -> i64 {
        if max_exclusive <= min_inclusive {
            return min_inclusive;
        }
        let span = (max_exclusive - min_inclusive) as f64;
        min_inclusive + (self.next() * span).floor() as i64
    }

    pub fn shuffle<T: Clone>(&mut self, items: &[T]) -> Vec<T> {
        let mut result = items.to_vec();
        for i in (1..result.len()).rev() {
            let j = self.int(0, (i + 1) as i64) as usize;
            result.swap(i, j);
        }
        result
    }

    pub fn pick<'a, T>(&mut self, items: &'a [T]) -> Result<&'a T, RngError> {
        if items.is_empty() {
            return Err(RngError::EmptyPool);
        }
        let idx = self.int(0, items.len() as i64) as usize;
        Ok(&items[idx])
    }

    /// Samples `count` distinct elements by running full-slice Fisher-Yates `shuffle`
    /// before truncating so downstream RNG state matches TypeScript bit-for-bit.
    pub fn sample<T: Clone>(&mut self, items: &[T], count: usize) -> Result<Vec<T>, RngError> {
        if count > items.len() {
            return Err(RngError::SampleCountExceedsPool {
                count,
                pool_size: items.len(),
            });
        }
        let mut shuffled = self.shuffle(items);
        shuffled.truncate(count);
        Ok(shuffled)
    }

    pub fn bool(&mut self, probability: f64) -> bool {
        self.next() < probability
    }
}

pub fn create_rng(seed: &str) -> Rng {
    Rng::new(seed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deterministic_for_same_seed_and_distinct_for_different_seeds() {
        let mut a = create_rng("seed-1");
        let mut b = create_rng("seed-1");
        assert_eq!(
            [a.next(), a.next(), a.next()],
            [b.next(), b.next(), b.next()]
        );

        let mut c = create_rng("seed-2");
        assert_ne!(create_rng("seed-1").next(), c.next());
    }

    #[test]
    fn next_and_int_bounds() {
        let mut rng = create_rng("range");
        for _ in 0..1000 {
            let value = rng.next();
            assert!((0.0..1.0).contains(&value));
        }

        let mut rng = create_rng("int");
        for _ in 0..500 {
            let value = rng.int(3, 7);
            assert!((3..7).contains(&value));
        }
        assert_eq!(create_rng("x").int(5, 5), 5);
        assert_eq!(create_rng("x").int(5, 1), 5);
    }

    #[test]
    fn shuffle_sample_pick_and_bool() {
        let input = [1, 2, 3, 4, 5, 6, 7, 8];
        let mut rng = create_rng("shuffle");
        let mut sorted = rng.shuffle(&input);
        sorted.sort_unstable();
        assert_eq!(sorted, input);

        let pool = ["a", "b", "c", "d", "e"];
        let mut rng = create_rng("sample");
        for _ in 0..100 {
            let picked = rng.sample(&pool, 3).unwrap();
            assert_eq!(picked.len(), 3);
            let unique: std::collections::HashSet<_> = picked.iter().copied().collect();
            assert_eq!(unique.len(), 3);
        }

        assert!(matches!(
            create_rng("x").sample(&[1, 2], 3),
            Err(RngError::SampleCountExceedsPool {
                count: 3,
                pool_size: 2
            })
        ));
        assert!(matches!(
            create_rng("x").pick::<i32>(&[]),
            Err(RngError::EmptyPool)
        ));

        let mut rng = create_rng("bool");
        let trues = (0..10_000).filter(|_| rng.bool(0.25)).count();
        let ratio = trues as f64 / 10_000.0;
        assert!((0.22..0.28).contains(&ratio));
    }
}
