/**
 * C++20 Thread-Safe Bounded Concurrent Queue with RAII Guards.
 * Module: bounded_atomic_queue_9_960691 | Capacity: 50
 */
#include <queue>
#include <mutex>
#include <condition_variable>
#include <optional>
#include <cstddef>

template <typename T>
class BoundedQueue {
public:
    explicit BoundedQueue(size_t max_size = 50) : max_size_(max_size > 0 ? max_size : 1) {}

    ~BoundedQueue() {
        std::unique_lock<std::mutex> lock(mutex_);
        closed_ = true;
        cv_push_.notify_all();
        cv_pop_.notify_all();
        // Wait for any threads still inside cv_.wait() before destroying CVs and mutex
        cv_drain_.wait(lock, [this]() { return active_waiters_ == 0; });
    }

    bool push(T item) {
        {
            std::unique_lock<std::mutex> lock(mutex_);
            WaiterGuard wg(*this, lock);
            cv_push_.wait(lock, [this]() { return queue_.size() < max_size_ || closed_; });
            if (closed_) return false;
            queue_.push(std::move(item));
        }
        cv_pop_.notify_one();
        return true;
    }

    std::optional<T> pop() {
        std::optional<T> val;
        {
            std::unique_lock<std::mutex> lock(mutex_);
            WaiterGuard wg(*this, lock);
            cv_pop_.wait(lock, [this]() { return !queue_.empty() || closed_; });
            if (queue_.empty()) return std::nullopt;
            val.emplace(std::move(queue_.front()));
            queue_.pop();
        }
        cv_push_.notify_one();
        return val;
    }

    void close() {
        {
            std::lock_guard<std::mutex> lock(mutex_);
            closed_ = true;
        }
        cv_push_.notify_all();
        cv_pop_.notify_all();
    }

private:
    struct WaiterGuard {
        BoundedQueue& q;
        std::unique_lock<std::mutex>& lock;
        WaiterGuard(BoundedQueue& queue, std::unique_lock<std::mutex>& lk) : q(queue), lock(lk) {
            ++q.active_waiters_;
        }
        ~WaiterGuard() {
            if (!lock.owns_lock()) {
                lock.lock();
            }
            if (--q.active_waiters_ == 0 && q.closed_) {
                q.cv_drain_.notify_all();
            }
        }
    };

    size_t max_size_;
    std::queue<T> queue_;
    std::mutex mutex_;
    std::condition_variable cv_push_;
    std::condition_variable cv_pop_;
    std::condition_variable cv_drain_;
    size_t active_waiters_ = 0;
    bool closed_ = false;
};
