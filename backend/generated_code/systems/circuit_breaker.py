"""
Three-State Resilient Circuit Breaker (CLOSED, OPEN, HALF-OPEN).
Module: circuit_breaker_17_5c7ca8 | Failure Threshold: 3 | Recovery: 1.0s
"""
import threading
import time
from enum import Enum
from typing import Callable, Any

class State(Enum):
    CLOSED = "CLOSED"
    OPEN = "OPEN"
    HALF_OPEN = "HALF_OPEN"

class CircuitBreaker:
    def __init__(self, failure_threshold: int = 3, recovery_time: float = 1.0):
        self.failure_threshold = max(1, int(failure_threshold))
        self.recovery_time = max(0.0, float(recovery_time))
        self.failure_count = 0
        self.state = State.CLOSED
        self.last_state_change = time.monotonic()
        self._lock = threading.Lock()
        self._half_open_in_flight = False

    def call(self, func: Callable, *args, **kwargs) -> Any:
        is_half_open_probe = False
        with self._lock:
            now = time.monotonic()
            if self.state == State.OPEN:
                if now - self.last_state_change > self.recovery_time:
                    self.state = State.HALF_OPEN
                    self._half_open_in_flight = True
                    is_half_open_probe = True
                else:
                    raise RuntimeError("Circuit breaker is OPEN: fast failing call")
            elif self.state == State.HALF_OPEN:
                if self._half_open_in_flight:
                    raise RuntimeError("Circuit breaker is HALF_OPEN: probe already in flight")
                self._half_open_in_flight = True
                is_half_open_probe = True

        try:
            result = func(*args, **kwargs)
        except Exception as e:
            with self._lock:
                fail_now = time.monotonic()
                self.failure_count += 1
                if is_half_open_probe:
                    self._half_open_in_flight = False
                    self.state = State.OPEN
                    self.last_state_change = fail_now
                elif self.failure_count >= self.failure_threshold:
                    self.state = State.OPEN
                    self.last_state_change = fail_now
            raise e

        with self._lock:
            if is_half_open_probe:
                self._half_open_in_flight = False
            if self.state == State.HALF_OPEN or is_half_open_probe:
                self.state = State.CLOSED
                self.failure_count = 0
                self.last_state_change = time.monotonic()
            elif self.state == State.CLOSED:
                self.failure_count = 0
        return result

def test_circuit_breaker():
    cb = CircuitBreaker(failure_threshold=2, recovery_time=0.01)
    def ok_fn(): return 200
    assert cb.call(ok_fn) == 200
