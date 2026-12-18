"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type FormHTMLAttributes,
  type ReactNode,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { WorkspaceControlIcon } from "@/components/workspace-control-icon";
import {
  buildLiveFilterQuery,
  createLiveSearchTimer,
  liveFilterNavigationMode,
  type LiveFilterMode,
} from "@/lib/live-filter-query";

type Overrides = Record<string, string>;
type ScopeValue = {
  isPending: boolean;
  /** Pagination links report here so the list dims while the next page loads. */
  setLinkPending: (pending: boolean) => void;
  navigate: (params: URLSearchParams, mode: "push" | "replace") => void;
};
type FormValue = {
  /** Apply the form's current values, with explicit values for fields that are not native inputs. */
  apply: (overrides?: Overrides) => void;
  clear: () => void;
};

const ScopeContext = createContext<ScopeValue | null>(null);
const FormContext = createContext<FormValue | null>(null);

/** Soft navigation for list filters: keeps the layout, the focused field and the old list on screen while loading. */
export function LiveFilterScope({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [isTransitionPending, startTransition] = useTransition();
  const [isLinkPending, setLinkPending] = useState(false);
  const isPending = isTransitionPending || isLinkPending;
  const navigate = useCallback(
    (params: URLSearchParams, mode: "push" | "replace") => {
      const query = params.toString();
      const href = query ? `${pathname}?${query}` : pathname;
      startTransition(() => {
        if (mode === "push") router.push(href, { scroll: false });
        else router.replace(href, { scroll: false });
      });
    },
    [pathname, router],
  );
  const value = useMemo(() => ({ isPending, navigate, setLinkPending }), [isPending, navigate]);
  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>;
}

/** Dims the list while a filter change is loading, without replacing it with a skeleton. */
export function LiveFilterPending({ children, className = "" }: { children: ReactNode; className?: string }) {
  const scope = useContext(ScopeContext);
  return (
    <div aria-busy={scope?.isPending || undefined} className={`${className} transition-opacity duration-150 motion-reduce:transition-none ${scope?.isPending ? "opacity-60" : ""}`}>
      {children}
    </div>
  );
}

export function useLiveFilterScope() {
  return useContext(ScopeContext);
}

export function useLiveFilterForm() {
  return useContext(FormContext);
}

const isTextField = (element: EventTarget | null): element is HTMLInputElement =>
  element instanceof HTMLInputElement && (element.type === "text" || element.type === "search");

type Props = Omit<FormHTMLAttributes<HTMLFormElement>, "onSubmit" | "onChange" | "onInput" | "action" | "method"> & {
  /** Return false to block applying (e.g. invalid dates). Show your own error message. */
  validate?: (form: HTMLFormElement) => boolean;
  /** Values the page uses when a param is absent; they are left out of the URL and do not count as an active filter. */
  defaults?: Record<string, string>;
};

export function LiveFilterForm({ children, validate, defaults = {}, ...props }: Props) {
  const scope = useContext(ScopeContext);
  const searchParams = useSearchParams();
  const form = useRef<HTMLFormElement>(null);
  const [timer] = useState(() => createLiveSearchTimer());

  const apply = useCallback(
    (overrides: Overrides = {}, mode: LiveFilterMode = "discrete") => {
      const element = form.current;
      if (!element || !scope) return;
      timer.cancel();
      if (validate && !validate(element)) return;
      const next = buildLiveFilterQuery(new FormData(element), overrides, defaults);
      if (next.toString() === searchParams.toString()) return;
      scope.navigate(next, liveFilterNavigationMode(next, mode));
    },
    [defaults, scope, searchParams, timer, validate],
  );

  const clear = useCallback(() => {
    if (!scope) return;
    timer.cancel();
    for (const control of Array.from(form.current?.elements ?? [])) {
      if (control instanceof HTMLInputElement && control.type !== "hidden" && control.name) control.value = "";
    }
    scope.navigate(new URLSearchParams(), "replace");
  }, [scope, timer]);

  // Keep the fields in step with the URL (Back/Forward, "Hapus filter"), except the one being typed in.
  useEffect(() => {
    const element = form.current;
    if (!element) return;
    for (const control of Array.from(element.elements)) {
      if (!(control instanceof HTMLInputElement || control instanceof HTMLSelectElement) || !control.name) continue;
      if (control instanceof HTMLInputElement && control.type === "hidden") continue;
      if (document.activeElement === control) continue;
      const wanted = searchParams.get(control.name) ?? defaults[control.name] ?? (control instanceof HTMLSelectElement ? control.options[0]?.value ?? "" : "");
      if (control.value !== wanted) control.value = wanted;
    }
  }, [defaults, searchParams]);

  useEffect(() => timer.cancel, [timer]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    apply({}, "discrete");
  }

  const value = useMemo<FormValue>(() => ({ apply: (overrides) => apply(overrides, "discrete"), clear }), [apply, clear]);

  return (
    <FormContext.Provider value={value}>
      <form
        {...props}
        ref={form}
        noValidate
        onSubmit={submit}
        onInput={(event) => {
          if (!isTextField(event.target)) return;
          timer.schedule(() => apply({}, "typing"));
        }}
        onChange={(event) => {
          if (isTextField(event.target)) return;
          apply({}, "discrete");
        }}
      >
        {children}
      </form>
    </FormContext.Provider>
  );
}

/** "Hapus filter" button for a LiveFilterForm: clears every field and returns to the bare list. */
export function LiveFilterClear({ label = "Hapus filter", className = "ws-button-secondary size-11 shrink-0 p-0" }: { label?: string; className?: string }) {
  const live = useLiveFilterForm();
  return (
    <button type="button" aria-label={label} title={label} onClick={() => live?.clear()} className={className}>
      <WorkspaceControlIcon name="close" />
    </button>
  );
}
