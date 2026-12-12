import { FFT } from "kissfft-js";
import { blackman, hann } from "window-function";

/** Concrete sample weighting applied before a custom FFT. */
export type FFTWindow = "rectangular" | "hann" | "blackman";

/* eslint-disable no-param-reassign */
/**
 * Mod support wrapping with negative numbers
 *
 * @param {number} x
 * @param {number} y
 */
export const mod = (x: number, y: number) => (x % y + y) % y;

/** Adds an offset to an index and wraps the result into `[0, l)`. */
export const wrap = (i: number, $: number, l: number) => mod(i + $, l);

/**
 * Copy a Float32Array by given offset and length,
 * support negative pointer, will be wrapped correctly
 *
 * @param {Float32Array} src
 * @param {number} [$begin]
 * @param {number} [length]
 * @returns
 */
export const sliceWrap = (src: Float32Array, $begin?: number, length?: number) => {
    if (typeof $begin === "undefined") $begin = 0;
    if (typeof length === "undefined") length = src.length - $begin;
    const dest = new Float32Array(length);
    length = Math.min(src.length, length);
    let $dest = 0;
    while (length) {
        $begin = mod($begin, src.length);
        const amount = Math.min(length, src.length - $begin);
        if ($begin === 0 && amount === src.length) dest.set(src, $dest);
        else dest.set(src.subarray($begin, $begin + amount), $dest);
        $begin += amount;
        length -= amount;
        $dest += amount;
    }
    return dest;
};

/**
 * Set a Float32Array with another by given offset,
 * support negative pointer, will be wrapped correctly
 *
 * @param {Float32Array} dest
 * @param {Float32Array} src
 * @param {number} [$dest]
 * @returns
 */
export const setWrap = (dest: Float32Array, src: Float32Array, $dest?: number) => {
    if (typeof $dest === "undefined") $dest = 0;
    let $src = 0;
    let length = Math.min(dest.length, src.length);
    while (length) {
        $dest = mod($dest, dest.length);
        const amount = Math.min(length, dest.length - $dest);
        if ($src === 0 && amount === src.length) dest.set(src, $dest);
        dest.set(sliceWrap(src, $src, amount), $dest);
        $src += amount;
        $dest += amount;
        length -= amount;
    }
    return dest;
};

/**
 * CanvasRenderingContext2D.fillRect with wrap
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 */
export const fillRectWrap = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, canvasWidth?: number, canvasHeight?: number) => {
    let width = canvasWidth;
    let height = canvasHeight;
    if (!width && !height) ({ width, height } = ctx.canvas);
    else if (!width) width = ctx.canvas.width;
    else if (!height) height = ctx.canvas.height;
    let $x = 0;
    while ($x < w) {
        let $y = 0;
        const startX = wrap($x + x, 0, width);
        const drawW = startX + w < width ? w : width - startX;
        while ($y < h) {
            const startY = wrap($y + y, 0, height);
            const drawH = startY + h < height ? h : height - startY;
            ctx.fillRect(startX, startY, drawW, drawH);
            $y += drawH;
        }
        $x += drawW;
    }
};

/**
 * Calculates one half-spectrum of dB magnitude and wrapped phase.
 *
 * Rectangular mode matches NumPy's unscaled `rfft`: a unit impulse produces
 * magnitude one and phase zero at every retained bin. Hann mode matches the
 * reference plotter by dividing the windowed signal by `N / 4`. Blackman keeps
 * coherent-gain amplitude normalization for captured-signal analysis.
 *
 * @param {Float32Array} t
 * @param {FFT} fft
 * @param {FFTWindow} windowMode sample weighting applied before the transform
 * @returns magnitude and phase arrays derived from the same FFT
 */
export const getFrequencyDomainFrame = (t: Float32Array, fft: FFT, windowMode: FFTWindow = "blackman") => {
    let magnitudeScale = 1;
    if (windowMode === "blackman") {
        let windowSum = 0;
        for (let sampleIndex = 0; sampleIndex < t.length; sampleIndex++) {
            const coefficient = blackman(sampleIndex, t.length);
            t[sampleIndex] *= coefficient;
            windowSum += coefficient;
        }
        magnitudeScale = 2 / windowSum;
    } else if (windowMode === "hann") {
        for (let sampleIndex = 0; sampleIndex < t.length; sampleIndex++) {
            t[sampleIndex] *= hann(sampleIndex, t.length);
        }
        magnitudeScale = 4 / t.length;
    }
    const ffted = fft.forward(t);
    const magnitudeDb = new Float32Array(t.length / 2);
    const phase = new Float32Array(t.length / 2);
    for (let i = 0; i < magnitudeDb.length; i++) {
        const real = ffted[i * 2];
        const imaginary = ffted[i * 2 + 1];
        magnitudeDb[i] = 20 * Math.log10((real ** 2 + imaginary ** 2) ** 0.5 * magnitudeScale);
        const phaseValue = Math.atan2(imaginary, real);
        phase[i] = phaseValue === 0 ? 0 : phaseValue;
    }
    return { magnitudeDb, phase };
};

/** Calculates the dB magnitude spectrum retained by the historical API. */
export const getFrequencyDomainData = (t: Float32Array, fft: FFT) => getFrequencyDomainFrame(t, fft).magnitudeDb;

/** Estimates the dominant frequency (Hz) as the peak bin of a power spectrum. */
export const estimateFreq = (fft: Float32Array, sampleRate: number) => {
    let index = 0;
    let max = -Infinity;
    let i = fft.length;
    while (i-- > 1) {
        const cur = fft[i];
        if (cur <= max) continue;
        max = cur;
        index = i;
    }
    return sampleRate / 2 * index / fft.length;
};

/** Converts an FFT bin index to its center frequency in Hz. */
export const indexToFreq = (i: number, fftBins: number, sampleRate: number) => (i % fftBins) / fftBins * sampleRate / 2;

/** Root-mean-square level of a sample buffer. */
export const getRms = (t: Float32Array) => {
    let i = t.length;
    let squareSum = 0;
    while (i--) {
        squareSum += t[i] ** 2;
    }
    return (squareSum / t.length) ** 0.5;
};

/**
 * Formats a duration in seconds as `m:ss.mmm`, e.g. `0:01.250`.
 *
 * Computed from the number rather than through a `Date`, whose getters use the
 * local time zone (UTC+5:30 would add 30 minutes). Minutes do not wrap at an hour.
 */
export const formatDuration = (sec: number) => {
    const ms = Math.floor(sec * 1000);
    const min = Math.floor(ms / 60000);
    const s = `0${Math.floor(ms / 1000) % 60}`.slice(-2);
    return `${min}:${s}.${`00${ms % 1000}`.slice(-3)}`;
};

/**
 * `localStorage` wrapper that never throws.
 *
 * Browsers block storage in private mode or when quota is exceeded; each
 * operation is guarded so callers can read/write settings without try/catch.
 */
export const safeStorage = (() => {
    const tryLocalStorage = (method: string, ...rest: any[]) => {
        try {
            return localStorage[method](...rest);
        } catch {
            return "";
        }
    };

    return {
        setItem: (key: string, val: string) => tryLocalStorage("setItem", key, val),
        removeItem: (key: string) => tryLocalStorage("removeItem", key),
        getItem: (key: string) => tryLocalStorage("getItem", key)
    };
})();
