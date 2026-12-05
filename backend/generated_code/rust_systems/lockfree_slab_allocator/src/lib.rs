use std::alloc::{alloc, dealloc, Layout};
use std::ptr::NonNull;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicUsize, Ordering};

const CACHE_LINE_SIZE: usize = 64;
const EMPTY_IDX: u32 = u32::MAX;

#[inline]
fn pack_head(tag: u32, idx: u32) -> u64 {
    ((tag as u64) << 32) | (idx as u64)
}

#[inline]
fn unpack_head(packed: u64) -> (u32, u32) {
    ((packed >> 32) as u32, (packed & 0xFFFF_FFFF) as u32)
}

pub struct LockFreeSlabArena {
    block_size: usize,
    capacity: usize,
    free_head: AtomicU64,
    next_slots: Box<[AtomicU32]>,
    in_use: Box<[AtomicBool]>,
    allocated_count: AtomicUsize,
    buffer: NonNull<u8>,
    layout: Layout,
}

unsafe impl Send for LockFreeSlabArena {}
unsafe impl Sync for LockFreeSlabArena {}

impl LockFreeSlabArena {
    pub fn new(capacity: usize, block_size: usize) -> Result<Self, &'static str> {
        if capacity == 0 || block_size == 0 || capacity >= (EMPTY_IDX as usize) {
            return Err("invalid capacity or block_size");
        }

        let aligned_block_size = block_size
            .checked_add(CACHE_LINE_SIZE - 1)
            .map(|v| v & !(CACHE_LINE_SIZE - 1))
            .ok_or("block_size overflow")?;
        let total_size = aligned_block_size
            .checked_mul(capacity)
            .ok_or("total arena size overflow")?;
        if total_size == 0 {
            return Err("zero-sized arena layout");
        }

        let layout = Layout::from_size_align(total_size, CACHE_LINE_SIZE)
            .map_err(|_| "invalid memory layout")?;

        let raw_ptr = unsafe { alloc(layout) };
        let buffer = NonNull::new(raw_ptr).ok_or("memory allocation failed")?;

        let mut next_vec = Vec::with_capacity(capacity);
        let mut use_vec = Vec::with_capacity(capacity);
        for i in 0..capacity {
            let nxt = if i + 1 < capacity { (i + 1) as u32 } else { EMPTY_IDX };
            next_vec.push(AtomicU32::new(nxt));
            use_vec.push(AtomicBool::new(false));
        }

        Ok(Self {
            block_size: aligned_block_size,
            capacity,
            free_head: AtomicU64::new(pack_head(0, 0)),
            next_slots: next_vec.into_boxed_slice(),
            in_use: use_vec.into_boxed_slice(),
            allocated_count: AtomicUsize::new(0),
            buffer,
            layout,
        })
    }

    pub fn allocate(&self) -> Option<*mut u8> {
        loop {
            let cur = self.free_head.load(Ordering::Acquire);
            let (tag, idx) = unpack_head(cur);
            if idx == EMPTY_IDX {
                return None;
            }
            let next_idx = self.next_slots[idx as usize].load(Ordering::Acquire);
            let next_packed = pack_head(tag.wrapping_add(1), next_idx);
            if self
                .free_head
                .compare_exchange_weak(cur, next_packed, Ordering::AcqRel, Ordering::Acquire)
                .is_ok()
            {
                self.in_use[idx as usize].store(true, Ordering::Release);
                self.allocated_count.fetch_add(1, Ordering::AcqRel);
                let offset = (idx as usize) * self.block_size;
                return Some(unsafe { self.buffer.as_ptr().add(offset) });
            }
        }
    }

    pub fn deallocate(&self, ptr: *mut u8) {
        if ptr.is_null() {
            return;
        }
        let base = self.buffer.as_ptr() as usize;
        let addr = ptr as usize;
        let total_bytes = self.capacity * self.block_size;
        if addr < base || addr - base >= total_bytes {
            return;
        }
        let rel = addr - base;
        if rel % self.block_size != 0 {
            return;
        }
        let idx = rel / self.block_size;
        // Reject duplicate frees before mutating the lock-free list or counter
        if !self.in_use[idx].swap(false, Ordering::AcqRel) {
            return;
        }
        self.allocated_count.fetch_sub(1, Ordering::AcqRel);

        loop {
            let cur = self.free_head.load(Ordering::Acquire);
            let (tag, head_idx) = unpack_head(cur);
            self.next_slots[idx].store(head_idx, Ordering::Release);
            let next_packed = pack_head(tag.wrapping_add(1), idx as u32);
            if self
                .free_head
                .compare_exchange_weak(cur, next_packed, Ordering::AcqRel, Ordering::Acquire)
                .is_ok()
            {
                return;
            }
        }
    }

    pub fn allocated_count(&self) -> usize {
        self.allocated_count.load(Ordering::Acquire)
    }

    pub fn capacity(&self) -> usize {
        self.capacity
    }
}

impl Drop for LockFreeSlabArena {
    fn drop(&mut self) {
        unsafe {
            dealloc(self.buffer.as_ptr(), self.layout);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::LockFreeSlabArena;

    #[test]
    fn alloc_and_free_round_trip() {
        let arena = LockFreeSlabArena::new(4, 64).unwrap();
        let ptr = arena.allocate().expect("expected one block");
        assert!(!ptr.is_null());
        assert_eq!(arena.allocated_count(), 1);

        arena.deallocate(ptr);
        assert_eq!(arena.allocated_count(), 0);
    }

    #[test]
    fn full_capacity_is_supported() {
        let arena = LockFreeSlabArena::new(3, 64).unwrap();
        let mut ptrs = Vec::new();

        for _ in 0..3 {
            let ptr = arena.allocate().expect("slot should exist");
            ptrs.push(ptr);
        }

        assert!(arena.allocate().is_none());

        for ptr in ptrs {
            arena.deallocate(ptr);
        }

        assert_eq!(arena.allocated_count(), 0);
    }
}
