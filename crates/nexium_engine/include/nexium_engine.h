#ifndef NEXIUM_ENGINE_H
#define NEXIUM_ENGINE_H

#ifdef __cplusplus
extern "C" {
#endif

char *nexium_engine_version(void);
void nexium_free_string(char *ptr);

char *nexium_sha256_hex(const char *input);
char *nexium_seal_envelope(const char *plaintext, const char *key_hex, const char *aad);
char *nexium_open_envelope(const char *packet_hex, const char *key_hex, const char *aad);

int nexium_journal_init(const char *vault_dir);
int nexium_journal_append(const char *vault_dir, const char *chat_id, const char *msg_id, const char *payload_json, long long ttl_ms);
char *nexium_journal_read_window_json(const char *vault_dir, const char *chat_id, int limit);
int nexium_journal_delete_message(const char *vault_dir, const char *chat_id, const char *msg_id);
int nexium_journal_purge_expired(const char *vault_dir);
int nexium_journal_wipe_all(const char *vault_dir);

void nexium_sticker_trie_clear(void);
void nexium_sticker_trie_insert(const char *id, const char *tags_csv, int is_fav, int recent_score);
char *nexium_sticker_trie_query_json(const char *prefix, int offset, int limit);
char *nexium_eval_power_policy_json(int ac_online, int battery_pct, int temp_deci_c, const char *vault_dir);

unsigned int nexium_abi_version(void);
char *nexium_gpu_step_vsync_json(unsigned long long vsync_ns, int hardware_hz, int ac_online, int battery_pct, int temp_deci_c);
char *nexium_text_shape_paragraph_json(const char *text, float max_width_px, float font_size_px, int rtl_base);
char *nexium_layout_virtual_slice_json(int item_count, float item_height_px, float scroll_y, float viewport_h, float overscan_px);

#ifdef __cplusplus
}
#endif

#endif
