//! Deep Thinking Tree-of-Thought (ToT) Multi-Branch Reasoning Engine
//! Module: deep_thinking_tot_engine_5_eed328 | Max Branch Depth: 30

#[derive(Debug, Clone)]
pub struct ThoughtNode {
    pub id: usize,
    pub parent_id: Option<usize>,
    pub proposition: String,
    pub confidence: f32,
    pub logic_score: f32,
}

pub struct TreeOfThought {
    nodes: Vec<ThoughtNode>,
    beam_width: usize,
}

impl TreeOfThought {
    pub fn new(beam_width: usize) -> Self {
        Self {
            nodes: Vec::new(),
            beam_width: beam_width.max(1),
        }
    }

    pub fn add_thought(&mut self, parent_id: Option<usize>, proposition: &str, confidence: f32) -> usize {
        let id = self.nodes.len();
        let safe_conf = if confidence.is_finite() {
            confidence.clamp(0.0, 1.0)
        } else {
            0.0
        };
        let safe_parent = parent_id.filter(|&pid| pid < id);
        self.nodes.push(ThoughtNode {
            id,
            parent_id: safe_parent,
            proposition: proposition.to_string(),
            confidence: safe_conf,
            logic_score: safe_conf,
        });
        id
    }

    pub fn beam_candidates(&self) -> Vec<&ThoughtNode> {
        if self.nodes.is_empty() {
            return Vec::new();
        }
        let mut is_parent = vec![false; self.nodes.len()];
        for n in &self.nodes {
            if let Some(pid) = n.parent_id {
                if pid < is_parent.len() {
                    is_parent[pid] = true;
                }
            }
        }
        let mut leaves: Vec<&ThoughtNode> = self
            .nodes
            .iter()
            .filter(|n| !is_parent[n.id])
            .collect();
        if leaves.is_empty() {
            leaves = self.nodes.iter().collect();
        }
        leaves.sort_by(|a, b| b.logic_score.total_cmp(&a.logic_score));
        leaves.truncate(self.beam_width);
        leaves
    }

    pub fn select_best_trajectory(&self) -> Vec<usize> {
        let candidates = self.beam_candidates();
        let Some(best_node) = candidates.first().copied() else {
            return Vec::new();
        };

        let mut path = Vec::new();
        let mut curr = Some(best_node.id);
        let mut steps = 0usize;
        while let Some(id) = curr {
            if steps >= self.nodes.len() {
                break;
            }
            let Some(node) = self.nodes.get(id) else {
                break;
            };
            path.push(id);
            curr = node.parent_id.filter(|&pid| pid < id);
            steps += 1;
        }
        path.reverse();
        path
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_tot_beam_search() {
        let mut tot = TreeOfThought::new(3);
        let root = tot.add_thought(None, "Premise: X is true", 0.95);
        let b1 = tot.add_thought(Some(root), "Deduction: Therefore Y is true", 0.92);
        let path = tot.select_best_trajectory();
        assert_eq!(path, vec![root, b1]);
    }

    #[test]
    fn test_tot_nan_and_invalid_parent_safe() {
        let mut tot = TreeOfThought::new(2);
        let root = tot.add_thought(Some(999), "Invalid parent sanitized", f32::NAN);
        let c1 = tot.add_thought(Some(root), "Child branch", 0.85);
        assert_eq!(tot.select_best_trajectory(), vec![root, c1]);
    }
}
