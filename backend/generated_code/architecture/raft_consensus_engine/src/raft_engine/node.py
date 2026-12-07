from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Dict, List, Optional, Set


class NodeRole(str, Enum):
    FOLLOWER = "follower"
    CANDIDATE = "candidate"
    LEADER = "leader"


@dataclass
class LogEntry:
    term: int
    index: int
    command: Any


class RaftNode:
    def __init__(self, node_id: str, peers: Optional[List[str]] = None):
        self.node_id = node_id
        self.peers = peers or []
        self.current_term = 0
        self.voted_for: Optional[str] = None
        self.role = NodeRole.FOLLOWER
        self.log: List[LogEntry] = [LogEntry(term=0, index=0, command=None)]
        self.commit_index = 0
        self.last_applied = 0
        self.acked_peers: Dict[int, Set[str]] = {}

    def _quorum_size(self) -> int:
        cluster_size = 1 + len(self.peers)
        return (cluster_size // 2) + 1

    def request_vote(self, term: int, candidate_id: str) -> Dict[str, Any]:
        if term < self.current_term:
            return {"term": self.current_term, "granted": False}
        if term > self.current_term:
            self.current_term = term
            self.voted_for = None
            self.role = NodeRole.FOLLOWER

        if self.voted_for in (None, candidate_id):
            self.voted_for = candidate_id
            return {"term": self.current_term, "granted": True}
        return {"term": self.current_term, "granted": False}

    def append_entries(
        self,
        term: int,
        leader_id: str,
        entries: List[LogEntry],
        leader_commit: int,
        prev_log_index: Optional[int] = None,
        prev_log_term: Optional[int] = None,
    ) -> Dict[str, Any]:
        if term < self.current_term:
            return {"term": self.current_term, "success": False}

        if term > self.current_term:
            self.current_term = term
            self.voted_for = None
        self.role = NodeRole.FOLLOWER

        # Raft log consistency check on prev_log_index / prev_log_term
        if prev_log_index is not None:
            if prev_log_index < 0 or prev_log_index >= len(self.log):
                return {"term": self.current_term, "success": False}
            if prev_log_term is not None and self.log[prev_log_index].term != prev_log_term:
                return {"term": self.current_term, "success": False}

        for entry in entries:
            if entry.index < 1 or entry.index > len(self.log):
                return {"term": self.current_term, "success": False}
            if entry.index == len(self.log):
                self.log.append(entry)
            elif self.log[entry.index].term != entry.term:
                self.log = self.log[:entry.index]
                self.log.append(entry)

        if leader_commit > self.commit_index:
            self.commit_index = min(leader_commit, len(self.log) - 1)
            self.last_applied = self.commit_index

        return {"term": self.current_term, "success": True}

    def become_leader(self) -> None:
        self.current_term += 1
        self.role = NodeRole.LEADER
        self.voted_for = self.node_id

    def acknowledge_entry(self, index: int, peer_id: str) -> bool:
        if self.role is not NodeRole.LEADER or index <= 0 or index >= len(self.log):
            return False
        acks = self.acked_peers.setdefault(index, {self.node_id})
        acks.add(peer_id)
        if len(acks) >= self._quorum_size() and self.log[index].term == self.current_term:
            if index > self.commit_index:
                self.commit_index = index
                self.last_applied = index
            return True
        return False

    def propose(self, command: Any) -> LogEntry:
        if self.role is not NodeRole.LEADER:
            raise RuntimeError("Only leaders can propose entries")

        entry = LogEntry(term=self.current_term, index=len(self.log), command=command)
        self.log.append(entry)
        self.acked_peers[entry.index] = {self.node_id}
        if len(self.acked_peers[entry.index]) >= self._quorum_size():
            self.commit_index = entry.index
            self.last_applied = entry.index
        return entry
