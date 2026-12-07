from __future__ import annotations

import heapq
import math
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Set, Tuple


@dataclass
class HnswNode:
    vector: List[float]
    neighbors: List[int] = field(default_factory=list)


class HnswIndex:
    def __init__(self, dim: int, m: int = 8):
        self.dim = dim
        self.m = max(1, int(m))
        self.nodes: List[HnswNode] = []

    def _distance(self, a: List[float], b: List[float]) -> float:
        return math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)))

    def _beam_search(self, query: List[float], ef: int) -> List[Tuple[int, float]]:
        if not self.nodes:
            return []
        entry_id = 0
        entry_dist = self._distance(query, self.nodes[entry_id].vector)
        visited: Set[int] = {entry_id}
        candidates: List[Tuple[float, int]] = [(entry_dist, entry_id)]
        results: List[Tuple[float, int]] = [(entry_dist, entry_id)]

        while candidates:
            cur_dist, cur_id = heapq.heappop(candidates)
            worst_dist = max(r[0] for r in results) if results else float("inf")
            if len(results) >= ef and cur_dist > worst_dist:
                break

            for nb_id in self.nodes[cur_id].neighbors:
                if nb_id in visited:
                    continue
                visited.add(nb_id)
                dist = self._distance(query, self.nodes[nb_id].vector)
                if len(results) < ef or dist < worst_dist:
                    heapq.heappush(candidates, (dist, nb_id))
                    results.append((dist, nb_id))
                    if len(results) > ef:
                        results.sort(key=lambda x: x[0])
                        results.pop()
                    worst_dist = max(r[0] for r in results)

        results.sort(key=lambda x: x[0])
        return [(idx, dist) for dist, idx in results]

    def _prune_neighbors(self, node_id: int) -> None:
        node = self.nodes[node_id]
        if len(node.neighbors) <= self.m:
            return
        scored = [
            (self._distance(node.vector, self.nodes[nb].vector), nb)
            for nb in node.neighbors
        ]
        scored.sort(key=lambda x: x[0])
        node.neighbors = [nb for _, nb in scored[:self.m]]

    def add_vector(self, vector: List[float]) -> int:
        if len(vector) != self.dim:
            raise ValueError(f"Expected dimension {self.dim}, got {len(vector)}")

        node_id = len(self.nodes)
        new_node = HnswNode(vector=vector[:])

        if node_id > 0:
            ef_construction = max(self.m * 2, 16)
            candidates = self._beam_search(vector, ef_construction)
            selected = [idx for idx, _ in candidates[:self.m]]
            new_node.neighbors = selected
            self.nodes.append(new_node)
            for nb_id in selected:
                if node_id not in self.nodes[nb_id].neighbors:
                    self.nodes[nb_id].neighbors.append(node_id)
                    self._prune_neighbors(nb_id)
        else:
            self.nodes.append(new_node)

        return node_id

    def query(self, vector: List[float], top_k: int = 3) -> List[Tuple[int, float]]:
        if len(vector) != self.dim:
            raise ValueError(f"Expected dimension {self.dim}, got {len(vector)}")
        if top_k <= 0 or not self.nodes:
            return []

        ef_search = max(top_k * 2, self.m * 2)
        results = self._beam_search(vector, ef_search)
        return results[:top_k]
