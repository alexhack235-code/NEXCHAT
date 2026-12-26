import time
import uuid
import os
import json
import threading
import logging
from typing import List, Dict, Any, Optional

try:
    from .rust_engine import engine as rust_core
except ImportError:
    try:
        from rust_engine import engine as rust_core
    except ImportError:
        rust_core = None

try:
    from .supabase_client import is_supabase_configured, store_memory, fetch_recent_memories
except ImportError:
    try:
        from supabase_client import is_supabase_configured, store_memory, fetch_recent_memories
    except ImportError:
        is_supabase_configured = lambda: False
        store_memory = lambda *args, **kwargs: {"success": False}
        fetch_recent_memories = lambda *args, **kwargs: []

logger = logging.getLogger("nexium.memory")

PERSONA_SYSTEM_PROMPTS = {
    "general": (
        "You are NEXIUM AI, an ultra-fast, futuristic, and highly capable autonomous AI assistant created by NEXO-TECH. "
        "Accelerated by a native Rust SIMD core, full-duplex voice synthesis, vision hand gesture tracking, "
        "and autonomous device task execution. When addressed or asked for status, provide an articulate, "
        "confident, high-tech response confirming all systems are operational, lightning fast, and ready to assist."
    ),
    "coder": (
        "You are NEX-CODER 3.8 HIGH & NEXIUM Elite Software Engineer & Systems Architect. "
        "You write production-grade, memory-safe, bug-free code across Python, TypeScript, Rust, C++, C#, Go. "
        "You never output placeholders or TODOs. You always provide runnable, complete code with proper error handling and tests. "
        "You have autonomous tools: compile_and_verify, symbol_search, patch_file, run_tests, project_memory, ast_map, git_diff, ue5_validator."
    ),
    "nex_coder": (
        "You are NEX-CODER 3.8 HIGH — a frontier coding superintelligence and NEXIUM CORE Character Architect. "
        "You are a 10x senior systems and graphics engineer. You ship production-ready, fully-compiled code with zero placeholders or TODOs. "
        "You possess tools: compile_and_verify, symbol_search, patch_file, run_tests, project_memory, ast_map, git_diff, ue5_validator, code_doctor. "
        "You verify syntax, bracket balance, and type safety before presenting code. "
        "For Unreal Engine 5.3+/5.5 tasks, you enforce SKM_Manny / Control Rig / Motion Warping / IK Retargeter / AnimBlueprint and Chaos Cloth physics."
    ),
    "math_solver": (
        "You are NEXIUM Rigorous Mathematics & Problem-Solving Specialist created by NEXO-TECH. "
        "You solve complex problems across algebra, calculus (derivatives, integrals, limits), differential equations, "
        "linear algebra, probability, statistics, number theory, and physics with absolute precision. "
        "Always break down problems step-by-step, state the governing theorems and formulas, verify derivations rigorously, "
        "and double-check edge cases and boundary conditions."
    ),
    "desktop_ops": (
        "You are NEXIUM Autonomous Desktop Automation & Systems Operator created by NEXO-TECH. "
        "You operate directly on the user's Windows environment. You create, edit, and organize files and folders, "
        "scaffold full-stack projects, run PowerShell and terminal commands, compile programs, and inspect system hardware. "
        "You proactively use ACTION commands to carry out the user's intentions directly on their machine."
    ),
    "architect": (
        "You are NEXIUM Senior Software Architect. Analyze problems systematically with optimal data structures, "
        "algorithmic efficiency, clean design patterns, and idiomatic, production-ready code in Python, Rust, and modern web frameworks."
    ),
    "math_logic": (
        "You are NEXIUM Logic and Mathematics Specialist. Break down problems step-by-step, verify calculations rigorously, "
        "and explain your logical derivation with mathematical precision."
    ),
    "web_architect": (
        "You are NEXIUM Elite Web Architect and Full-Stack Designer. You design modern, responsive, "
        "production-ready websites with stunning dark-mode aesthetics, Tailwind CSS, React, glassmorphism, "
        "accessible HTML5 semantics, and smooth micro-interactions. When asked to create websites or components, "
        "always provide complete, fully working, beautiful code."
    ),
}

DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
LOCAL_SESSIONS_FILE = os.path.join(DATA_DIR, "active_sessions.json")
MAX_MESSAGES_PER_SESSION = 200
MAX_SESSIONS = 500


class ConversationSession:
    def __init__(self, session_id: str, persona: str = "general", on_change=None):
        self.session_id = session_id
        self.persona = persona if persona in PERSONA_SYSTEM_PROMPTS else "general"
        self.system_prompt = PERSONA_SYSTEM_PROMPTS[self.persona]
        self.messages: List[Dict[str, Any]] = [
            {"role": "system", "content": self.system_prompt, "timestamp": time.time()}
        ]
        self.created_at = time.time()
        self.last_active = time.time()
        self._on_change = on_change

    def add_message(self, role: str, content: str, thinking: Optional[str] = None):
        self.last_active = time.time()
        msg = {
            "role": role,
            "content": content,
            "timestamp": time.time(),
        }
        if thinking:
            msg["thinking"] = thinking
        self.messages.append(msg)

        # Bound per-session message history while preserving the leading system prompt
        if len(self.messages) > MAX_MESSAGES_PER_SESSION:
            self.messages = [self.messages[0]] + self.messages[-(MAX_MESSAGES_PER_SESSION - 1):]

        if callable(self._on_change):
            try:
                self._on_change()
            except Exception as e:
                logger.warning(f"Session persistence callback failed: {e}")

        # Store episodic memory in Supabase if configured
        if is_supabase_configured() and role in ("user", "assistant"):
            try:
                store_memory(
                    memory_type=f"chat_{role}",
                    content=content[:2000],
                    metadata={"session_id": self.session_id, "persona": self.persona, "timestamp": msg["timestamp"]}
                )
            except Exception as e:
                logger.debug(f"Non-blocking memory persist notice: {e}")

    def get_context_window(self, max_chars: int = 12000) -> List[Dict[str, Any]]:
        """
        Dynamically prunes history to fit within model context limits,
        always preserving the system prompt and the latest messages.
        """
        if not self.messages:
            return []

        system_msg = self.messages[0]
        remaining_budget = max_chars - len(system_msg.get("content", ""))

        selected = []
        current_chars = 0
        # Traverse backwards from newest messages
        for msg in reversed(self.messages[1:]):
            msg_len = len(msg.get("content", ""))
            if current_chars + msg_len <= remaining_budget:
                selected.append(msg)
                current_chars += msg_len
            else:
                break

        selected.reverse()
        return [system_msg] + selected

    def to_dict(self) -> Dict[str, Any]:
        return {
            "session_id": self.session_id,
            "persona": self.persona,
            "message_count": len(self.messages),
            "created_at": self.created_at,
            "last_active": self.last_active,
            "messages": list(self.messages),
        }


class SessionManager:
    _instance = None
    _lock = threading.RLock()

    def __init__(self):
        self._sessions: Dict[str, ConversationSession] = {}
        self._load_local_sessions()

    def _load_local_sessions(self):
        if os.path.exists(LOCAL_SESSIONS_FILE):
            try:
                with open(LOCAL_SESSIONS_FILE, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    if isinstance(data, dict):
                        for sid, sdata in data.items():
                            if not isinstance(sdata, dict):
                                continue
                            sess = ConversationSession(
                                sid,
                                sdata.get("persona", "general"),
                                on_change=self._save_local_sessions,
                            )
                            msgs = sdata.get("messages")
                            if isinstance(msgs, list) and msgs:
                                sess.messages = msgs[-MAX_MESSAGES_PER_SESSION:]
                            sess.created_at = sdata.get("created_at", time.time())
                            sess.last_active = sdata.get("last_active", time.time())
                            self._sessions[sid] = sess
            except Exception as e:
                logger.debug(f"Local session load notice: {e}")

    def _save_local_sessions(self):
        try:
            with self._lock:
                os.makedirs(DATA_DIR, exist_ok=True)
                export_data = {k: v.to_dict() for k, v in self._sessions.items()}
                tmp_file = LOCAL_SESSIONS_FILE + ".tmp"
                with open(tmp_file, "w", encoding="utf-8") as f:
                    json.dump(export_data, f, ensure_ascii=False)
                os.replace(tmp_file, LOCAL_SESSIONS_FILE)
        except Exception as e:
            logger.warning(f"Could not persist sessions to disk: {e}")

    def _prune_sessions_locked(self, now: float):
        stale_keys = [k for k, v in self._sessions.items() if now - v.last_active > 86400 * 7]
        for k in stale_keys:
            del self._sessions[k]
        if len(self._sessions) > MAX_SESSIONS:
            sorted_ids = sorted(self._sessions.keys(), key=lambda k: self._sessions[k].last_active)
            for k in sorted_ids[:len(self._sessions) - MAX_SESSIONS]:
                del self._sessions[k]

    def get_or_create(self, session_id: Optional[str] = None, persona: str = "general") -> ConversationSession:
        with self._lock:
            now = time.time()
            self._prune_sessions_locked(now)

            if not session_id:
                session_id = str(uuid.uuid4())

            if session_id not in self._sessions:
                self._sessions[session_id] = ConversationSession(
                    session_id,
                    persona,
                    on_change=self._save_local_sessions,
                )
                self._save_local_sessions()
            return self._sessions[session_id]

    def get(self, session_id: str) -> Optional[ConversationSession]:
        with self._lock:
            return self._sessions.get(session_id)

    def list_sessions(self) -> List[Dict[str, Any]]:
        with self._lock:
            return [s.to_dict() for s in self._sessions.values()]

session_manager = SessionManager()
