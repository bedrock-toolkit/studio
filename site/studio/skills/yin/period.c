// Fixed buffers cover 50–800 Hz at sampling rates up to 12 kHz.
static float frame[512];
static float normalized[243];
float *frame_buffer(void) { return frame; }

// First trough of the cumulative-mean normalized difference, with parabolic refinement.
// A negative return marks an unvoiced or out-of-range frame.
float measure(float rate, int min_lag, int max_lag) {
    if (min_lag < 2 || max_lag > 240 || min_lag >= max_lag) return -1;
    float sum = 0, power = 0;
    for (int j = 0; j < max_lag; j++) {
        sum += frame[j];
        power += frame[j] * frame[j];
    }
    float mean = sum / max_lag;
    if (power / max_lag - mean * mean < 0.000001f) return -1;

    float cumulative = 0;
    normalized[0] = 1;
    for (int lag = 1; lag <= max_lag + 1; lag++) {
        float difference = 0;
        for (int j = 0; j < max_lag; j++) {
            float delta = frame[j] - frame[j + lag];
            difference += delta * delta;
        }
        cumulative += difference;
        normalized[lag] = cumulative > 0 ? difference * lag / cumulative : 1;
    }
    for (int lag = min_lag; lag <= max_lag; lag++) {
        if (normalized[lag] >= 0.1f) continue;
        while (lag < max_lag && normalized[lag + 1] < normalized[lag]) lag++;
        float before = normalized[lag - 1], after = normalized[lag + 1];
        float denominator = 2 * (before + after - 2 * normalized[lag]);
        float shift = denominator > 0 ? (before - after) / denominator : 0;
        if (shift < -0.5f || shift > 0.5f) shift = 0;
        float hz = rate / (lag + shift);
        return (hz >= 50 && hz <= 800) ? hz : -1;
    }
    return -1;
}
