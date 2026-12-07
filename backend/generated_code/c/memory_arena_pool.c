/**
 * Fast O(1) Linear Bump Arena Memory Allocator in C11.
 * Module: memory_arena_pool_10_e481c3 | Arena Size: 55 * 1024 Bytes
 */
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    uint8_t *buffer;
    size_t capacity;
    size_t offset;
} MemoryArena;

static inline MemoryArena arena_create(size_t capacity) {
    MemoryArena arena;
    arena.buffer = capacity > 0 ? (uint8_t *)malloc(capacity) : NULL;
    arena.capacity = arena.buffer ? capacity : 0;
    arena.offset = 0;
    return arena;
}

static inline void *arena_alloc(MemoryArena *arena, size_t size, size_t align) {
    if (!arena || !arena->buffer || size == 0 || align == 0 || (align & (align - 1u)) != 0) {
        return NULL;
    }
    if (arena->offset > arena->capacity) {
        return NULL;
    }

    uintptr_t base = (uintptr_t)arena->buffer;
    uintptr_t current_ptr = base + arena->offset;
    if (current_ptr < base) {
        return NULL;
    }

    uintptr_t mask = (uintptr_t)(align - 1u);
    if (current_ptr > UINTPTR_MAX - mask) {
        return NULL;
    }

    uintptr_t aligned_ptr = (current_ptr + mask) & ~mask;
    size_t aligned_offset = (size_t)(aligned_ptr - base);
    if (aligned_offset >= arena->capacity || size > arena->capacity - aligned_offset) {
        return NULL; // Out of memory in arena
    }

    arena->offset = aligned_offset + size;
    return (void *)aligned_ptr;
}

static inline void arena_reset(MemoryArena *arena) {
    if (!arena) return;
    arena->offset = 0;
}

static inline void arena_destroy(MemoryArena *arena) {
    if (!arena) return;
    if (arena->buffer) {
        free(arena->buffer);
        arena->buffer = NULL;
    }
    arena->capacity = 0;
    arena->offset = 0;
}
