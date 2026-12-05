/* Bedrock Studio. Recognise written speaker labels in one UTF-8 line. */
#include <stdint.h>

static int speaker_begin, speaker_end, words_begin;
static double seconds;

int get_speaker_begin(void) { return speaker_begin; }
int get_speaker_end(void) { return speaker_end; }
int get_words_begin(void) { return words_begin; }
double get_seconds(void) { return seconds; }

static int digit(uint8_t b) { return b >= '0' && b <= '9'; }
static int space(uint8_t b) { return b == ' ' || b == '\t'; }

/* [MM:SS], [HH:MM:SS], and optional 1–3 fractional second digits. */
static int stamp(const uint8_t *s, int n) {
    unsigned int part[3] = {0, 0, 0};
    int pos = 1, parts = 0;
    for (;;) {
        int begin = pos;
        while (pos < n && digit(s[pos])) {
            if (pos - begin == 6) return 0;
            part[parts] = part[parts] * 10 + (s[pos++] - '0');
        }
        if (pos == begin || (parts && (pos - begin != 2 || part[parts] >= 60))) return 0;
        parts++;
        if (pos == n || s[pos] != ':') break;
        if (parts == 3) return 0;
        pos++;
    }
    if (parts < 2) return 0;
    double total = parts == 2 ? part[0] * 60.0 + part[1] :
                               part[0] * 3600.0 + part[1] * 60.0 + part[2];
    if (pos < n && (s[pos] == '.' || s[pos] == ',')) {
        int fraction = 0, scale = 1, first = ++pos;
        while (pos < n && digit(s[pos])) {
            if (pos - first == 3) return 0;
            fraction = fraction * 10 + (s[pos++] - '0');
            scale *= 10;
        }
        if (first == pos) return 0;
        total += (double)fraction / scale;
    }
    if (pos >= n || s[pos] != ']') return 0;
    seconds = total;
    return pos + 1;
}

int header(const uint8_t *s, int n) {
    int pos = 0;
    seconds = -1;
    while (pos < n && space(s[pos])) pos++;
    if (pos < n && s[pos] == '[') {
        int used = stamp(s + pos, n - pos);
        if (!used) return 0;
        pos += used;
        while (pos < n && space(s[pos])) pos++;
    }
    speaker_begin = pos;
    while (pos < n && s[pos] != ':') {
        uint8_t b = s[pos++];
        if (b == '?' || b == '!' || b == '[' || b == ']' || b == '\r' || b == '\n') return 0;
    }
    if (pos == n || pos == speaker_begin || pos - speaker_begin > 160) return 0;
    speaker_end = pos;
    while (speaker_end > speaker_begin && space(s[speaker_end - 1])) speaker_end--;
    if (speaker_end == speaker_begin) return 0;
    pos++;
    if (pos < n && !space(s[pos])) return 0;
    if (pos < n) pos++;  /* Consume the separator, preserve any additional indentation. */
    words_begin = pos;
    return 1;
}
