import type { TermsOfUseStore } from "../runtime/TermsOfUseStore";

type TermsOfUseControllerOptions = {
    store: TermsOfUseStore;
    /** Shows `#modal-terms` (Bootstrap by default; tests pass a double). */
    showModal?: () => void;
    /** Hides `#modal-terms` (Bootstrap by default; tests pass a double). */
    hideModal?: () => void;
};

/**
 * Binds the terms of use modal of the Faust compilation service.
 *
 * Every upload of code to the service first calls {@link confirm}: the terms
 * are shown with Accept and Decline until the user accepts them, then never
 * again for the same version (TermsOfUseStore). A `.terms-of-use-link` shows
 * them for reading only. This controller owns the modal; it does not upload
 * anything and does not know which service is used.
 */
export class TermsOfUseController {
    private readonly store: TermsOfUseStore;
    private readonly showModal: () => void;
    private readonly hideModal: () => void;
    /** Settles the pending {@link confirm}, if any. */
    private settle: ((accepted: boolean) => void) | null = null;

    constructor(options: TermsOfUseControllerOptions) {
        this.store = options.store;
        this.showModal = options.showModal || (() => $("#modal-terms").modal("show"));
        this.hideModal = options.hideModal || (() => $("#modal-terms").modal("hide"));
    }

    /** Wires the Accept and Decline buttons, the modal's closing, and the reading links. */
    bind() {
        $("#terms-accept").on("click", () => {
            this.store.accept();
            this.finish(true);
            this.hideModal();
        });
        $("#terms-decline").on("click", () => {
            this.finish(false);
            this.hideModal();
        });
        // Closed by its cross, Escape or the backdrop: declined. `hide` fires as
        // the closing starts; `hidden` comes after the fade, when a new request
        // may already be waiting for its answer.
        $("#modal-terms").on("hide.bs.modal", () => this.finish(false));
        $("#modal-terms").on("hidden.bs.modal", () => {
            // Bootstrap 4 removes `modal-open` from the body when the terms close
            // over the export modal, which then can no longer scroll.
            if ($(".modal.show").length) $(document.body).addClass("modal-open");
        });
        $(".terms-of-use-link").on("click", (e) => {
            e.preventDefault();
            this.show(false);
        });
    }

    /**
     * Asks the user to accept the terms of use before code is sent to the
     * compilation service.
     *
     * @returns true when the current terms were accepted, now or before;
     *          false when the user declined or closed them
     */
    confirm(): Promise<boolean> {
        if (this.store.isAccepted()) return Promise.resolve(true);
        this.finish(false);
        return new Promise((resolve) => {
            this.settle = resolve;
            this.show(true);
        });
    }

    /**
     * Shows the terms, with Accept and Decline when an answer is awaited,
     * with Close only when they are shown for reading.
     */
    private show(asking: boolean) {
        $("#terms-asking").toggle(asking);
        $("#terms-reading").toggle(!asking);
        this.showModal();
    }

    /** Settles the pending confirmation once. */
    private finish(accepted: boolean) {
        const settle = this.settle;
        this.settle = null;
        if (settle) settle(accepted);
    }
}
