#define _GNU_SOURCE
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/sysinfo.h>
#include <unistd.h>
#ifdef __GLIBC__
#include <malloc.h>
#endif

static uint64_t read_proc_memavailable_kb(void) {
    FILE *fp = fopen("/proc/meminfo", "r");
    if (!fp) return 0;
    char line[256];
    uint64_t kb = 0;
    while (fgets(line, sizeof(line), fp)) {
        if (strncmp(line, "MemAvailable:", 13) == 0) {
            kb = strtoull(line + 13, NULL, 10);
            break;
        }
    }
    fclose(fp);
    return kb;
}

void nex_linux_query_sys(
    uint32_t *out_pid,
    uint32_t *out_cores,
    uint32_t *out_page_size,
    uint64_t *out_total_ram_mb,
    uint64_t *out_avail_ram_mb,
    uint32_t *out_mem_load_pct
) {
    if (out_pid) *out_pid = (uint32_t)getpid();

    long cores = sysconf(_SC_NPROCESSORS_ONLN);
    if (out_cores) *out_cores = (cores > 0) ? (uint32_t)cores : 1;

    long psize = sysconf(_SC_PAGESIZE);
    if (out_page_size) *out_page_size = (psize > 0) ? (uint32_t)psize : 4096;

    struct sysinfo si;
    memset(&si, 0, sizeof(si));
    uint64_t total_mb = 0;
    uint64_t avail_mb = 0;
    if (sysinfo(&si) == 0) {
        uint64_t unit = si.mem_unit ? (uint64_t)si.mem_unit : 1ULL;
        total_mb = ((uint64_t)si.totalram * unit) / (1024ULL * 1024ULL);
        uint64_t proc_kb = read_proc_memavailable_kb();
        if (proc_kb > 0) {
            avail_mb = proc_kb / 1024ULL;
        } else {
            avail_mb = (((uint64_t)si.freeram + (uint64_t)si.bufferram) * unit) / (1024ULL * 1024ULL);
        }
    }

    if (out_total_ram_mb) *out_total_ram_mb = total_mb;
    if (out_avail_ram_mb) *out_avail_ram_mb = avail_mb;

    uint32_t load_pct = 0;
    if (total_mb > 0 && avail_mb <= total_mb) {
        load_pct = (uint32_t)(((total_mb - avail_mb) * 100ULL) / total_mb);
    }
    if (out_mem_load_pct) *out_mem_load_pct = load_pct;
}

int32_t nex_linux_set_priority(int32_t active) {
    int target_nice = active ? -4 : 5;
    if (setpriority(PRIO_PROCESS, 0, target_nice) == 0) {
        return target_nice;
    }
    if (setpriority(PRIO_PROCESS, 0, 0) == 0) {
        return 0;
    }
    return 0;
}

int32_t nex_linux_trim_memory(void) {
#ifdef __GLIBC__
    return malloc_trim(0) ? 1 : 0;
#else
    return 1;
#endif
}
