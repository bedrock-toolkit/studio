/* Bedrock Studio. A small, disclosed English prompt screen. */
#include <stdint.h>

enum { QUESTION = 1, INVITATION = 2, SUGGESTED_ANSWER = 4, MULTIPLE = 8 };

static uint8_t lower(uint8_t b) { return b >= 'A' && b <= 'Z' ? b + 32 : b; }
static int word(uint8_t b) { return (lower(b) >= 'a' && lower(b) <= 'z') || b >= 128; }

static int phrase(const uint8_t *s, int n, int pos, const char *target) {
    if (pos && word(s[pos - 1])) return 0;
    while (*target) {
        if (pos >= n || lower(s[pos++]) != *target++) return 0;
    }
    return pos == n || !word(s[pos]);
}

int review(const uint8_t *s, int n) {
    static const char *const invitations[] = {"tell me", "walk me through", "talk me through", "describe"};
    static const char *const cues[] = {"don't you think", "wouldn't you agree", "wasn't it", "isn't it",
                                       "was it easy", "was it hard", "was it difficult", "obviously", "surely"};
    int flags = 0, marks = 0, start = 0;
    while (start < n && (s[start] == ' ' || s[start] == '\t' || s[start] == '\n')) start++;
    for (unsigned int i = 0; i < sizeof invitations / sizeof *invitations; i++) {
        if (phrase(s, n, start, invitations[i])) flags |= INVITATION;
    }
    for (int i = start; i < n; i++) {
        /* Repeated punctuation such as 'Really?!?' still introduces a single prompt. */
        if (s[i] == '?') {
            marks++;
            while (i + 1 < n && (s[i + 1] == '?' || s[i + 1] == '!')) i++;
        }
    }
    if (marks) flags |= QUESTION;
    if (!flags) return 0;
    if (marks > 1) flags |= MULTIPLE;
    for (int pos = start; pos < n; pos++) {
        if (pos && word(s[pos - 1])) continue;
        for (unsigned int i = 0; i < sizeof cues / sizeof *cues; i++) {
            if (phrase(s, n, pos, cues[i])) return flags | SUGGESTED_ANSWER;
        }
    }
    return flags;
}
