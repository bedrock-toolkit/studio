/* Bedrock Studio. Format a media fragment from known source times. */
#include <stdint.h>

/* A fragment is a bounded ASCII string. 96 bytes cover two 64-bit time values. */
static char fragment[96];
const char *get_fragment(void) { return fragment; }

static int put_seconds(int pos, uint64_t ms) {
    uint64_t sec = ms / 1000;
    int first = pos;
    do { fragment[pos++] = (char)('0' + sec % 10); sec /= 10; } while (sec);
    for (int a = first, b = pos - 1; a < b; a++, b--) {
        char c = fragment[a]; fragment[a] = fragment[b]; fragment[b] = c;
    }
    fragment[pos++] = '.';
    fragment[pos++] = (char)('0' + ms / 100 % 10);
    fragment[pos++] = (char)('0' + ms / 10 % 10);
    fragment[pos++] = (char)('0' + ms % 10);
    return pos;
}

int make_fragment(double start, double end) {
    /* At most JS Number.MAX_SAFE_INTEGER milliseconds. Never make up a bound. */
    if (!(start >= 0.0 && start <= 9007199254740.0)) return 0;
    if (end != -1.0 && !(end > start && end <= 9007199254740.0)) return 0;
    uint64_t start_ms = (uint64_t)(start * 1000.0 + 0.5);
    int pos = 0;
    const char *prefix = "t=npt:";
    while (*prefix) fragment[pos++] = *prefix++;
    pos = put_seconds(pos, start_ms);
    if (end != -1.0) {
        uint64_t end_ms = (uint64_t)(end * 1000.0 + 0.5);
        if (end_ms <= start_ms) return 0;
        fragment[pos++] = ',';
        pos = put_seconds(pos, end_ms);
    }
    return pos;
}
