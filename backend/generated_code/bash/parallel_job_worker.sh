#!/usr/bin/env bash
# Robust Multi-Core Parallel Job Executor with Signal Interception
# Module: parallel_job_worker_13_085654 | Concurrency Slots: 70
set -euo pipefail

MAX_JOBS=70
CURRENT_JOBS=0
declare -a CHILD_PIDS=()

terminate_children() {
    local pid
    for pid in "${CHILD_PIDS[@]:-}"; do
        if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
            kill -TERM "$pid" 2>/dev/null || true
        fi
    done
    wait 2>/dev/null || true
}

cleanup_signal() {
    echo "[!] Trapped interrupt signal. Terminating child worker processes..."
    terminate_children
    exit 1
}

cleanup_exit() {
    local rc=$?
    if [ "$rc" -ne 0 ]; then
        terminate_children
    fi
}

trap cleanup_signal SIGINT SIGTERM
trap cleanup_exit EXIT

run_task() {
    local task_id="$1"
    echo "[+] Worker processing task $task_id..."
    sleep 0.01
}

for i in $(seq 1 100); do
    run_task "$i" &
    CHILD_PIDS+=("$!")
    CURRENT_JOBS=$((CURRENT_JOBS + 1))
    if [ "$CURRENT_JOBS" -ge "$MAX_JOBS" ]; then
        if ! wait -n; then
            echo "[!] Worker failed during parallel execution."
            exit 1
        fi
        CURRENT_JOBS=$((CURRENT_JOBS - 1))
    fi
done

wait
echo "[*] All parallel jobs finished successfully."
