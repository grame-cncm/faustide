export type OscilloscopeYRangePreset = "-1,1" | "0,1" | "custom";

export type OscilloscopeYRange = {
    min: number;
    max: number;
};

const MULTI_CHANNEL_COLORS = [
    "#ff4d4d",
    "#ffd93d",
    "#6bcb77",
    "#4d96ff",
    "#c77dff",
    "#ff9f43"
];

/**
 * Returns the trace color for a waveform channel.
 * Channel 0 is red, channel 1 is yellow, followed by high-contrast hues.
 */
export const getOscilloscopeChannelColor = (channelIndex: number, channelCount: number): string => {
    if (channelCount <= 1) return "#FFFFFF";
    if (channelIndex < MULTI_CHANNEL_COLORS.length) return MULTI_CHANNEL_COLORS[channelIndex];
    return `hsl(${(channelIndex * 60) % 360}, 100%, 65%)`;
};

/**
 * Resolves the effective `[min, max]` Y-axis bounds after applying vertical zoom
 * around the range midpoint.
 */
export const resolveOscilloscopeYRange = (
    yMin: number,
    yMax: number,
    verticalZoom = 1
): OscilloscopeYRange => {
    const valid = Number.isFinite(yMin) && Number.isFinite(yMax) && yMax > yMin;
    const min = valid ? yMin : -1;
    const max = valid ? yMax : 1;
    const zoom = Number.isFinite(verticalZoom) && verticalZoom > 0 ? verticalZoom : 1;
    if (zoom === 1) return { min, max };
    const mid = (min + max) / 2;
    const halfSpan = ((max - min) / 2) * zoom;
    return { min: mid - halfSpan, max: mid + halfSpan };
};
