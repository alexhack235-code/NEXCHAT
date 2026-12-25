#define _GNU_SOURCE
#include <jni.h>
#include <math.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <sys/resource.h>
#include <sys/sysinfo.h>
#include <android/log.h>

#if defined(__aarch64__) || defined(__ARM_NEON)
#include <arm_neon.h>
#define NEX_HAS_NEON 1
#else
#define NEX_HAS_NEON 0
#endif

#if defined(__aarch64__)
extern uint64_t nex_arm64_read_cntvct(void);
extern uint64_t nex_arm64_read_cntfrq(void);
extern float nex_arm64_neon_peak_abs_f32(const float *ptr, int count);
extern void nex_arm64_neon_xor_bytes(uint8_t *dst, const uint8_t *src, uint8_t mask, int len);
extern uint32_t nex_arm64_classify_power_policy(int32_t ac_online, int32_t battery_pct, int32_t temp_deci_c);
#define NEX_HAS_ARM64_ASM 1
#else
#define NEX_HAS_ARM64_ASM 0
#endif

#define LOG_TAG "NexiumCCore"

static const char *nex_arch_name(void) {
#if defined(__aarch64__)
    return "arm64-v8a";
#elif defined(__arm__)
    return "armeabi-v7a";
#elif defined(__x86_64__)
    return "x86_64";
#elif defined(__i386__)
    return "x86";
#else
    return "unknown";
#endif
}

static unsigned long read_meminfo_kb(const char *prefix) {
    FILE *f = fopen("/proc/meminfo", "r");
    if (!f) return 0;
    char line[160];
    size_t plen = strlen(prefix);
    unsigned long kb = 0;
    while (fgets(line, sizeof(line), f)) {
        if (strncmp(line, prefix, plen) == 0) {
            sscanf(line + plen, "%lu", &kb);
            break;
        }
    }
    fclose(f);
    return kb;
}

static unsigned long read_max_cpu_khz(int cpu_cores) {
    unsigned long max_khz = 0;
    char path[128];
    int limit = cpu_cores > 16 ? 16 : cpu_cores;
    for (int i = 0; i < limit; i++) {
        snprintf(path, sizeof(path), "/sys/devices/system/cpu/cpu%d/cpufreq/cpuinfo_max_freq", i);
        FILE *f = fopen(path, "r");
        if (f) {
            unsigned long khz = 0;
            if (fscanf(f, "%lu", &khz) == 1 && khz > max_khz) {
                max_khz = khz;
            }
            fclose(f);
        }
    }
    return max_khz;
}

JNIEXPORT jstring JNICALL
Java_com_nexchat_app_NexNativeCorePlugin_nativeGetCCoreVersion(JNIEnv *env, jclass clazz) {
    return (*env)->NewStringUTF(env, "NEXIUM-C-ARM64-ASM-1.1.0");
}

JNIEXPORT jboolean JNICALL
Java_com_nexchat_app_NexNativeCorePlugin_nativeIsNeonEnabled(JNIEnv *env, jclass clazz) {
    return NEX_HAS_NEON ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jint JNICALL
Java_com_nexchat_app_NexNativeCorePlugin_nativeBoostThreadPriority(JNIEnv *env, jclass clazz, jint niceVal) {
    int clamped = niceVal;
    if (clamped < -8) clamped = -8;
    if (clamped > 10) clamped = 10;
    if (setpriority(PRIO_PROCESS, 0, clamped) == 0) {
        return clamped;
    }
    return getpriority(PRIO_PROCESS, 0);
}

JNIEXPORT jstring JNICALL
Java_com_nexchat_app_NexNativeCorePlugin_nativeGetCpuProfileJson(JNIEnv *env, jclass clazz) {
    int cpu_cores = (int)sysconf(_SC_NPROCESSORS_ONLN);
    if (cpu_cores <= 0) cpu_cores = 1;
    int current_cpu = sched_getcpu();
    unsigned long total_kb = read_meminfo_kb("MemTotal:");
    unsigned long avail_kb = read_meminfo_kb("MemAvailable:");
    unsigned long total_mb = total_kb / 1024UL;
    unsigned long avail_mb = avail_kb / 1024UL;
    unsigned long max_khz = read_max_cpu_khz(cpu_cores);
    unsigned long max_mhz = max_khz / 1000UL;

    uint64_t cntvct = 0;
    uint64_t cntfrq = 0;
#if NEX_HAS_ARM64_ASM
    cntvct = nex_arm64_read_cntvct();
    cntfrq = nex_arm64_read_cntfrq();
#endif

    const char *tier = "mid";
    int low_end = 0;
    if ((total_mb > 0 && total_mb <= 3500) || cpu_cores <= 4 || (max_mhz > 0 && max_mhz <= 1700)) {
        tier = "low";
        low_end = 1;
    } else if (total_mb >= 7000 && cpu_cores >= 8 && (max_mhz == 0 || max_mhz >= 2300)) {
        tier = "flagship";
    }

    char json_buf[640];
    snprintf(
        json_buf,
        sizeof(json_buf),
        "{\"arch\":\"%s\",\"neon\":%s,\"arm64Asm\":%s,\"cpuCores\":%d,\"activeCpu\":%d,\"maxCpuMhz\":%lu,\"totalRamMb\":%lu,\"availRamMb\":%lu,\"tier\":\"%s\",\"recommendedLowEnd\":%s,\"cntvct\":%llu,\"cntfrq\":%llu}",
        nex_arch_name(),
        NEX_HAS_NEON ? "true" : "false",
        NEX_HAS_ARM64_ASM ? "true" : "false",
        cpu_cores,
        current_cpu,
        max_mhz,
        total_mb,
        avail_mb,
        tier,
        low_end ? "true" : "false",
        (unsigned long long)cntvct,
        (unsigned long long)cntfrq
    );
    return (*env)->NewStringUTF(env, json_buf);
}

JNIEXPORT jstring JNICALL
Java_com_nexchat_app_NexNativeCorePlugin_nativeGetKernelTelemetryJson(JNIEnv *env, jclass clazz) {
    long page_size = sysconf(_SC_PAGESIZE);
    if (page_size <= 0) page_size = 4096;

    unsigned long total_pages = 0;
    unsigned long rss_pages = 0;
    unsigned long shared_pages = 0;
    FILE *f_statm = fopen("/proc/self/statm", "r");
    if (f_statm) {
        if (fscanf(f_statm, "%lu %lu %lu", &total_pages, &rss_pages, &shared_pages) < 2) {
            rss_pages = 0;
            shared_pages = 0;
        }
        fclose(f_statm);
    }

    int threads = 1;
    FILE *f_status = fopen("/proc/self/status", "r");
    if (f_status) {
        char line[160];
        while (fgets(line, sizeof(line), f_status)) {
            int parsed = 0;
            if (sscanf(line, "Threads:\t%d", &parsed) == 1 && parsed > 0) {
                threads = parsed;
                break;
            }
        }
        fclose(f_status);
    }

    struct sysinfo si;
    memset(&si, 0, sizeof(si));
    long uptime_sec = 0;
    unsigned long free_ram_mb = 0;
    if (sysinfo(&si) == 0) {
        uptime_sec = si.uptime;
        unsigned long long free_bytes = (unsigned long long)si.freeram * (unsigned long long)si.mem_unit;
        free_ram_mb = (unsigned long)(free_bytes / (1024ULL * 1024ULL));
    }

    unsigned long long rss_kb = ((unsigned long long)rss_pages * (unsigned long long)page_size) / 1024ULL;
    unsigned long long shared_kb = ((unsigned long long)shared_pages * (unsigned long long)page_size) / 1024ULL;
    int cpu_cores = (int)sysconf(_SC_NPROCESSORS_ONLN);
    if (cpu_cores <= 0) cpu_cores = 1;
    int active_cpu = sched_getcpu();

    char json_buf[560];
    snprintf(
        json_buf,
        sizeof(json_buf),
        "{\"arch\":\"%s\",\"neon\":%s,\"arm64Asm\":%s,\"pageSizeBytes\":%ld,\"rssKb\":%llu,\"sharedKb\":%llu,\"threads\":%d,\"cpuCores\":%d,\"activeCpu\":%d,\"freeRamMb\":%lu,\"uptimeSec\":%ld}",
        nex_arch_name(),
        NEX_HAS_NEON ? "true" : "false",
        NEX_HAS_ARM64_ASM ? "true" : "false",
        page_size,
        rss_kb,
        shared_kb,
        threads,
        cpu_cores,
        active_cpu,
        free_ram_mb,
        uptime_sec
    );
    return (*env)->NewStringUTF(env, json_buf);
}

JNIEXPORT jintArray JNICALL
Java_com_nexchat_app_NexNativeCorePlugin_nativeComputeWaveformPeaksNeon(
    JNIEnv *env,
    jclass clazz,
    jfloatArray samples,
    jint barCount
) {
    int bc = barCount;
    if (bc < 1) bc = 1;
    if (bc > 256) bc = 256;

    jint out_bars[256];
    if (!samples) {
        for (int i = 0; i < bc; i++) out_bars[i] = 16;
        jintArray empty_arr = (*env)->NewIntArray(env, bc);
        if (empty_arr) (*env)->SetIntArrayRegion(env, empty_arr, 0, bc, out_bars);
        return empty_arr;
    }

    jsize len = (*env)->GetArrayLength(env, samples);
    if (len <= 0) {
        for (int i = 0; i < bc; i++) out_bars[i] = 16;
        jintArray empty_arr = (*env)->NewIntArray(env, bc);
        if (empty_arr) (*env)->SetIntArrayRegion(env, empty_arr, 0, bc, out_bars);
        return empty_arr;
    }

    jboolean is_copy = JNI_FALSE;
    jfloat *ptr = (*env)->GetFloatArrayElements(env, samples, &is_copy);
    if (!ptr) {
        return NULL;
    }

    for (int b = 0; b < bc; b++) {
        int s0 = (int)(((long long)b * (long long)len) / bc);
        int s1 = (int)(((long long)(b + 1) * (long long)len) / bc);
        if (s1 <= s0) {
            s1 = s0 + 1;
            if (s1 > len) s1 = len;
        }

        float peak = 0.0f;
#if NEX_HAS_ARM64_ASM
        peak = nex_arm64_neon_peak_abs_f32(&ptr[s0], s1 - s0);
#else
        for (int i = s0; i < s1; i++) {
            float v = fabsf(ptr[i]);
            if (v > peak) peak = v;
        }
#endif
        if (peak < 0.0f) peak = 0.0f;
        if (peak > 1.0f) peak = 1.0f;
        out_bars[b] = (jint)(peak * 88.0f + 12.0f);
    }

    (*env)->ReleaseFloatArrayElements(env, samples, ptr, JNI_ABORT);

    jintArray result = (*env)->NewIntArray(env, bc);
    if (result) {
        (*env)->SetIntArrayRegion(env, result, 0, bc, out_bars);
    }
    return result;
}

static int32_t nex_read_sysfs_temp_deci_c(void) {
    for (int z = 0; z < 4; z++) {
        char path[96];
        snprintf(path, sizeof(path), "/sys/class/thermal/thermal_zone%d/temp", z);
        FILE *f = fopen(path, "r");
        if (f) {
            long val = -1;
            if (fscanf(f, "%ld", &val) == 1 && val > 1000) {
                fclose(f);
                return (int32_t)(val / 100L);
            }
            fclose(f);
        }
    }
    return -1;
}

JNIEXPORT jint JNICALL
Java_com_nexchat_app_NexNativeCorePlugin_nativeEvaluatePowerPolicyArm64(
    JNIEnv *env,
    jclass clazz,
    jint acOnline,
    jint batteryPct,
    jint tempDeciC
) {
    int32_t resolved_temp = (int32_t)tempDeciC;
    if (resolved_temp < 0) {
        resolved_temp = nex_read_sysfs_temp_deci_c();
    }
#if NEX_HAS_ARM64_ASM
    return (jint)nex_arm64_classify_power_policy((int32_t)(acOnline != 0), (int32_t)batteryPct, resolved_temp);
#else
    uint32_t mask = acOnline ? 1U : 0U;
    if (resolved_temp >= 380) mask |= 2U;
    if (!acOnline && batteryPct <= 20) mask |= 4U;
    if (acOnline && (batteryPct == 255 || batteryPct >= 25) && (resolved_temp < 0 || resolved_temp < 395)) mask |= 8U;
    return (jint)mask;
#endif
}
