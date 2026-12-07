//! High-Performance SIMD Vector Calculations in Rust
//! Module: rust_simd_ops_23_5750f8 | Vector Dimension: 120

pub struct VectorOps;

#[inline]
fn dot_f64_scalar(a: &[f32], b: &[f32]) -> (f64, bool) {
    let mut sum = 0.0f64;
    for (&x, &y) in a.iter().zip(b.iter()) {
        let xd = x as f64;
        let yd = y as f64;
        if !xd.is_finite() || !yd.is_finite() {
            return (0.0, false);
        }
        sum += xd * yd;
    }
    (sum, sum.is_finite())
}

#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "avx2", enable = "fma")]
unsafe fn dot_f64_avx2(a: &[f32], b: &[f32]) -> (f64, bool) {
    use std::arch::x86_64::*;
    let len = a.len().min(b.len());
    let mut i = 0usize;
    let mut acc = _mm256_setzero_pd();

    while i + 4 <= len {
        let va = _mm_loadu_ps(a.as_ptr().add(i));
        let vb = _mm_loadu_ps(b.as_ptr().add(i));
        let da = _mm256_cvtps_pd(va);
        let db = _mm256_cvtps_pd(vb);
        acc = _mm256_fmadd_pd(da, db, acc);
        i += 4;
    }

    let mut lanes = [0.0f64; 4];
    _mm256_storeu_pd(lanes.as_mut_ptr(), acc);
    let mut sum = lanes[0] + lanes[1] + lanes[2] + lanes[3];
    if !sum.is_finite() {
        return (0.0, false);
    }
    for j in i..len {
        let xd = a[j] as f64;
        let yd = b[j] as f64;
        if !xd.is_finite() || !yd.is_finite() {
            return (0.0, false);
        }
        sum += xd * yd;
    }
    (sum, sum.is_finite())
}

fn dot_f64_checked(a: &[f32], b: &[f32]) -> Option<f64> {
    if a.len() != b.len() || a.is_empty() {
        return None;
    }
    let (sum, ok) = {
        #[cfg(target_arch = "x86_64")]
        {
            if is_x86_feature_detected!("avx2") && is_x86_feature_detected!("fma") {
                unsafe { dot_f64_avx2(a, b) }
            } else {
                dot_f64_scalar(a, b)
            }
        }
        #[cfg(not(target_arch = "x86_64"))]
        {
            dot_f64_scalar(a, b)
        }
    };
    if ok { Some(sum) } else { None }
}

impl VectorOps {
    pub fn dot_product(a: &[f32], b: &[f32]) -> f32 {
        match dot_f64_checked(a, b) {
            Some(v) if (v as f32).is_finite() => v as f32,
            _ => 0.0,
        }
    }

    pub fn magnitude(a: &[f32]) -> f32 {
        match dot_f64_checked(a, a) {
            Some(v) if v >= 0.0 => {
                let m = v.sqrt();
                if m.is_finite() && (m as f32).is_finite() { m as f32 } else { 0.0 }
            }
            _ => 0.0,
        }
    }

    pub fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
        if a.len() != b.len() || a.is_empty() {
            return 0.0;
        }
        let Some(dot) = dot_f64_checked(a, b) else { return 0.0; };
        let Some(norm_a_sq) = dot_f64_checked(a, a) else { return 0.0; };
        let Some(norm_b_sq) = dot_f64_checked(b, b) else { return 0.0; };
        if norm_a_sq <= 1e-12 || norm_b_sq <= 1e-12 {
            return 0.0;
        }
        let sim = dot / (norm_a_sq.sqrt() * norm_b_sq.sqrt());
        if sim.is_finite() { sim as f32 } else { 0.0 }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_dot_product() {
        let v1 = [1.0, 2.0, 3.0];
        let v2 = [4.0, 5.0, 6.0];
        assert_eq!(VectorOps::dot_product(&v1, &v2), 32.0);
    }

    #[test]
    fn test_unequal_nan_and_large_values() {
        assert_eq!(VectorOps::dot_product(&[1.0, 2.0], &[1.0]), 0.0);
        assert_eq!(VectorOps::cosine_similarity(&[f32::NAN, 1.0], &[1.0, 1.0]), 0.0);
        let big = [1e30f32, 1e30f32, 1e30f32, 1e30f32];
        let sim = VectorOps::cosine_similarity(&big, &big);
        assert!((sim - 1.0).abs() < 1e-5);
    }
}
