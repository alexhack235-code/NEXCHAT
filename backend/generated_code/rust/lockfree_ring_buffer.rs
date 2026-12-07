//! Lock-Free Single-Producer Single-Consumer Ring Buffer
//! Module: lockfree_ring_buffer_4_228128 | Ring Slots: 25

use std::cell::UnsafeCell;
use std::mem::MaybeUninit;
use std::sync::atomic::{AtomicUsize, Ordering};

pub struct SpscRingBuffer<T> {
    buffer: Box<[UnsafeCell<MaybeUninit<T>>]>,
    capacity: usize,
    slot_count: usize,
    head: AtomicUsize,
    tail: AtomicUsize,
}

unsafe impl<T: Send> Send for SpscRingBuffer<T> {}
unsafe impl<T: Send> Sync for SpscRingBuffer<T> {}

impl<T> SpscRingBuffer<T> {
    pub fn new(capacity: usize) -> Self {
        let slot_count = if capacity == 0 { 1 } else { capacity + 1 };
        let mut buffer = Vec::with_capacity(slot_count);
        for _ in 0..slot_count {
            buffer.push(UnsafeCell::new(MaybeUninit::uninit()));
        }
        Self {
            buffer: buffer.into_boxed_slice(),
            capacity,
            slot_count,
            head: AtomicUsize::new(0),
            tail: AtomicUsize::new(0),
        }
    }

    pub fn capacity(&self) -> usize {
        self.capacity
    }

    pub fn push(&self, item: T) -> Result<(), T> {
        if self.capacity == 0 {
            return Err(item);
        }
        let tail = self.tail.load(Ordering::Relaxed);
        let next_tail = (tail + 1) % self.slot_count;
        let head = self.head.load(Ordering::Acquire);
        if next_tail == head {
            return Err(item);
        }
        unsafe {
            (*self.buffer[tail].get()).write(item);
        }
        self.tail.store(next_tail, Ordering::Release);
        Ok(())
    }

    pub fn pop(&self) -> Option<T> {
        if self.capacity == 0 {
            return None;
        }
        let head = self.head.load(Ordering::Relaxed);
        let tail = self.tail.load(Ordering::Acquire);
        if head == tail {
            return None;
        }
        let item = unsafe { (*self.buffer[head].get()).assume_init_read() };
        let next_head = (head + 1) % self.slot_count;
        self.head.store(next_head, Ordering::Release);
        Some(item)
    }

    pub fn is_empty(&self) -> bool {
        self.head.load(Ordering::Acquire) == self.tail.load(Ordering::Acquire)
    }

    pub fn is_full(&self) -> bool {
        if self.capacity == 0 {
            return true;
        }
        let head = self.head.load(Ordering::Acquire);
        let tail = self.tail.load(Ordering::Acquire);
        (tail + 1) % self.slot_count == head
    }

    pub fn len(&self) -> usize {
        if self.capacity == 0 {
            return 0;
        }
        let h = self.head.load(Ordering::Acquire);
        let t = self.tail.load(Ordering::Acquire);
        if t >= h {
            t - h
        } else {
            self.slot_count - (h - t)
        }
    }
}

impl<T> Drop for SpscRingBuffer<T> {
    fn drop(&mut self) {
        while self.pop().is_some() {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_spsc_full_wraparound_len() {
        let rb = SpscRingBuffer::new(3);
        assert_eq!(rb.len(), 0);
        assert!(rb.is_empty());
        assert!(rb.push(10).is_ok());
        assert!(rb.push(20).is_ok());
        assert!(rb.push(30).is_ok());
        assert_eq!(rb.len(), 3);
        assert!(rb.is_full());
        assert_eq!(rb.push(40), Err(40));

        assert_eq!(rb.pop(), Some(10));
        assert_eq!(rb.len(), 2);
        assert!(rb.push(40).is_ok());
        assert_eq!(rb.len(), 3);
        assert_eq!(rb.pop(), Some(20));
        assert_eq!(rb.pop(), Some(30));
        assert_eq!(rb.pop(), Some(40));
        assert_eq!(rb.pop(), None);
        assert_eq!(rb.len(), 0);
    }
}
