export type RealtimeScopeControls = {
    /** Main visible analyser canvas. */
    canvas: HTMLCanvasElement;
    /** Two-dimensional drawing context for the visible canvas. */
    ctx: CanvasRenderingContext2D;
    /** Offscreen rolling spectrogram cache. */
    spectTempCtx: CanvasRenderingContext2D;
    /** Mode cycling button. */
    btnSwitch: HTMLButtonElement;
    /** FFT-size cycling button. */
    btnSize: HTMLButtonElement;
    /** Current analyser channel button. */
    btnCh: HTMLButtonElement;
    /** Toggle button to display all channels simultaneously in oscilloscope mode. */
    btnMultiCh: HTMLButtonElement;
    /** Y-axis range preset selector for oscilloscope mode. */
    selectYRange: HTMLSelectElement;
    /** Container for custom Y-axis min/max inputs. */
    divYRangeCustom: HTMLDivElement;
    /** Custom Y-axis minimum input. */
    inputYMin: HTMLInputElement;
    /** Custom Y-axis maximum input. */
    inputYMax: HTMLInputElement;
    /** Icon inside the mode cycling button. */
    iSwitch: HTMLElement;
};

const enableTooltip = (element: HTMLElement) => {
    try {
        $(element).tooltip({ trigger: "hover", boundary: "viewport" });
    } catch (e) {} // eslint-disable-line no-empty
};

const createTooltipButton = (
    className: string,
    title: string,
    controller: HTMLDivElement,
    text = ""
) => {
    const button = document.createElement("button");
    button.className = className;
    button.setAttribute("data-toggle", "tooltip");
    button.setAttribute("data-placement", "top");
    button.setAttribute("title", title);
    if (text) button.innerText = text;
    controller.appendChild(button);
    enableTooltip(button);
    return button;
};

const createYRangeInput = (
    container: HTMLDivElement,
    className: string,
    labelText: string,
    defaultValue: number
) => {
    const input = document.createElement("input");
    input.className = className;
    input.type = "number";
    input.step = "0.1";
    input.value = `${defaultValue}`;
    input.setAttribute("aria-label", `${labelText} Y range`);
    input.title = `${labelText} Y`;
    container.appendChild(input);
    return input;
};

/**
 * Finds or creates the DOM owned by the real-time analyser `Scope`.
 *
 * The helper keeps the original class names, tooltip attributes, default
 * labels, and 1024x1024 spectrogram cache size so existing CSS, tests, and
 * host markup remain compatible while `Scope` becomes a thin coordinator.
 */
export const createRealtimeScopeControls = (
    container: HTMLDivElement,
    fftSize: number,
    channel: number
): RealtimeScopeControls => {
    const spectTempCtx = document.createElement("canvas").getContext("2d");
    spectTempCtx.canvas.height = 1024;
    spectTempCtx.canvas.width = 1024;

    let controller: HTMLDivElement;
    let canvas: HTMLCanvasElement;
    for (let index = 0; index < container.children.length; index++) {
        const element = container.children[index];
        if (element.classList.contains("scope-controller")) controller = element as HTMLDivElement;
        if (element.classList.contains("scope-canvas")) canvas = element as HTMLCanvasElement;
    }

    if (!controller) {
        controller = document.createElement("div");
        controller.classList.add("scope-controller");
        container.appendChild(controller);
    }
    if (!canvas) {
        canvas = document.createElement("canvas");
        canvas.classList.add("scope-canvas");
        canvas.setAttribute("data-toggle", "tooltip");
        canvas.setAttribute("data-placement", "left");
        canvas.setAttribute("title", "Input analyser");
        container.appendChild(canvas);
        enableTooltip(canvas);
    }

    let btnSwitch: HTMLButtonElement;
    let btnSize: HTMLButtonElement;
    let btnCh: HTMLButtonElement;
    let btnMultiCh: HTMLButtonElement;
    let selectYRange: HTMLSelectElement;
    let divYRangeCustom: HTMLDivElement;
    for (let index = 0; index < controller.children.length; index++) {
        const element = controller.children[index];
        if (element.classList.contains("scope-btn-switch")) btnSwitch = element as HTMLButtonElement;
        if (element.classList.contains("scope-btn-size")) btnSize = element as HTMLButtonElement;
        if (element.classList.contains("scope-btn-ch")) btnCh = element as HTMLButtonElement;
        if (element.classList.contains("scope-btn-multich")) btnMultiCh = element as HTMLButtonElement;
        if (element.classList.contains("scope-yrange-select")) selectYRange = element as HTMLSelectElement;
        if (element.classList.contains("scope-yrange-custom")) divYRangeCustom = element as HTMLDivElement;
    }

    if (!btnSwitch) {
        btnSwitch = createTooltipButton(
            "scope-btn-switch btn btn-outline-light btn-sm btn-overlay btn-overlay-icon",
            "Oscilloscope / Spectroscope / Spectrogram",
            controller
        );
    }
    if (!btnSize) {
        btnSize = createTooltipButton(
            "scope-btn-size btn btn-outline-light btn-sm btn-overlay",
            "Analyser Size",
            controller,
            fftSize + "samps"
        );
    }
    if (!btnCh) {
        btnCh = createTooltipButton(
            "scope-btn-ch btn btn-outline-light btn-sm btn-overlay",
            "Current Channel",
            controller,
            "ch " + (channel + 1).toString()
        );
    }
    if (!btnMultiCh) {
        btnMultiCh = createTooltipButton(
            "scope-btn-multich btn btn-outline-light btn-sm btn-overlay",
            "Toggle All Channels",
            controller,
            "all"
        );
    }
    if (!selectYRange) {
        selectYRange = document.createElement("select");
        selectYRange.className = "scope-yrange-select btn btn-outline-light btn-sm btn-overlay";
        selectYRange.setAttribute("aria-label", "Oscilloscope Y range");
        selectYRange.title = "Y-axis Range";
        [
            { value: "-1,1", label: "[-1, 1]" },
            { value: "0,1", label: "[0, 1]" },
            { value: "custom", label: "Custom" }
        ].forEach(({ value, label }) => {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = label;
            selectYRange.appendChild(option);
        });
        controller.appendChild(selectYRange);
    }
    if (!divYRangeCustom) {
        divYRangeCustom = document.createElement("div");
        divYRangeCustom.className = "scope-yrange-custom";
        divYRangeCustom.style.display = "none";
        controller.appendChild(divYRangeCustom);
    }
    let inputYMin = divYRangeCustom.querySelector<HTMLInputElement>(".scope-yrange-min");
    let inputYMax = divYRangeCustom.querySelector<HTMLInputElement>(".scope-yrange-max");
    if (!inputYMin) inputYMin = createYRangeInput(divYRangeCustom, "scope-yrange-min", "Bottom", -1);
    if (!inputYMax) inputYMax = createYRangeInput(divYRangeCustom, "scope-yrange-max", "Top", 1);

    let iSwitch: HTMLElement;
    for (let index = 0; index < btnSwitch.children.length; index++) {
        const element = btnSwitch.children[index];
        if (element.classList.contains("fas")) iSwitch = element as HTMLElement;
    }
    if (!iSwitch) {
        iSwitch = document.createElement("i");
        iSwitch.className = "fas fa-sm fa-wave-square";
        btnSwitch.appendChild(iSwitch);
    }

    return {
        canvas,
        ctx: canvas.getContext("2d"),
        spectTempCtx,
        btnSwitch,
        btnSize,
        btnCh,
        btnMultiCh,
        selectYRange,
        divYRangeCustom,
        inputYMin,
        inputYMax,
        iSwitch
    };
};
