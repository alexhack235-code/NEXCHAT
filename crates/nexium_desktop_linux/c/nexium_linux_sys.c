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

#include <dirent.h>
void nex_linux_query_power(int32_t *out_ac_online, int32_t *out_pct, int32_t *out_temp_deci_c) {
    int32_t ac = 0;
    int32_t pct = 255;
    int32_t temp_deci = -1;

    DIR *d = opendir("/sys/class/power_supply");
    if (d) {
        struct dirent *ent;
        while ((ent = readdir(d)) != NULL) {
            if (ent->d_name[0] == '.') continue;
            char p[256];
            snprintf(p, sizeof(p), "/sys/class/power_supply/%s/online", ent->d_name);
            FILE *f = fopen(p, "r");
            if (f) {
                int v = 0;
                if (fscanf(f, "%d", &v) == 1 && v == 1) ac = 1;
                fclose(f);
            }
            snprintf(p, sizeof(p), "/sys/class/power_supply/%s/capacity", ent->d_name);
            f = fopen(p, "r");
            if (f) {
                int v = 255;
                if (fscanf(f, "%d", &v) == 1 && v >= 0 && v <= 100) pct = v;
                fclose(f);
            }
            snprintf(p, sizeof(p), "/sys/class/power_supply/%s/status", ent->d_name);
            f = fopen(p, "r");
            if (f) {
                char st[32] = {0};
                if (fgets(st, sizeof(st), f) && strncmp(st, "Charging", 8) == 0) ac = 1;
                fclose(f);
            }
        }
        closedir(d);
    }

    FILE *ft = fopen("/sys/class/thermal/thermal_zone0/temp", "r");
    if (ft) {
        long millideg = -1;
        if (fscanf(ft, "%ld", &millideg) == 1 && millideg > 0) {
            temp_deci = (millideg > 1000) ? (int32_t)(millideg / 100L) : (int32_t)(millideg * 10L);
        }
        fclose(ft);
    }

    if (out_ac_online) *out_ac_online = ac;
    if (out_pct) *out_pct = pct;
    if (out_temp_deci_c) *out_temp_deci_c = temp_deci;
}
