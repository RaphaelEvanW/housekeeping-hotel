"use client";

import { useState, useSyncExternalStore, type SubmitEvent } from "react";

import { authClient } from "@/lib/auth-client";

const subscribe = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

export function LoginForm() {
  const hydrated = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  const [isPending, setIsPending] = useState(false);
  const [message, setMessage] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!hydrated || isPending) return;

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");

    setIsPending(true);
    setMessage("");

    try {
      const { error } = await authClient.signIn.email({
        email,
        password,
      });

      if (error) {
        setMessage(
          "Login gagal. Periksa email dan kata sandi, lalu coba lagi.",
        );
        return;
      }

      window.location.replace("/start");
    } catch {
      setMessage("Tidak dapat menghubungi server. Coba lagi.");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <form
      method="post"
      onSubmit={handleSubmit}
      aria-busy={isPending}
      aria-describedby={message ? "login-message" : undefined}
      className="grid gap-5"
    >
      <div>
        <label
          htmlFor="email"
          className="mb-2 block text-sm font-medium text-white"
        >
          Email
        </label>

        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="nama@hotel.com"
          required
          disabled={!hydrated || isPending}
          className="min-h-12 w-full min-w-0 rounded-md border border-white/20 bg-ws-sidebar/95 px-3 py-3 text-base text-white backdrop-blur-sm supports-[backdrop-filter:blur(1px)]:bg-ws-sidebar/25 placeholder:text-ws-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-accent disabled:cursor-wait"
        />
      </div>

      <div>
        <label
          htmlFor="password"
          className="mb-2 block text-sm font-medium text-white"
        >
          Kata sandi
        </label>

        <div className="relative">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="Masukkan kata sandi"
            required
            disabled={!hydrated || isPending}
            className="min-h-12 w-full min-w-0 rounded-md border border-white/20 bg-ws-sidebar/95 py-3 pr-12 pl-3 text-base text-white backdrop-blur-sm supports-[backdrop-filter:blur(1px)]:bg-ws-sidebar/25 placeholder:text-ws-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-accent disabled:cursor-wait"
          />
          <button
            type="button"
            aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
            aria-pressed={showPassword}
            disabled={!hydrated || isPending}
            onClick={() => setShowPassword((visible) => !visible)}
            className="absolute inset-y-0 right-1 grid min-h-11 w-11 place-items-center rounded-md text-ws-muted hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-accent disabled:cursor-wait"
          >
            <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className="size-5 fill-none stroke-current stroke-2">
              {showPassword ? (
                <>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9.9 5.2A10.8 10.8 0 0112 5c5 0 8.5 4.5 9 7-.2 1.1-.9 2.2-1.8 3.2M6.2 6.2C3.8 7.7 2.3 10 2 12c.5 2.5 4 7 10 7 1.2 0 2.3-.2 3.3-.6" />
                </>
              ) : (
                <>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                  <circle cx="12" cy="12" r="3" />
                </>
              )}
            </svg>
          </button>
        </div>
      </div>

      {message ? (
        <p
          id="login-message"
          role="alert"
          className="rounded-md border border-hk-danger bg-ws-sidebar/95 px-3 py-3 text-sm leading-6 text-hk-danger"
        >
          {message}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={!hydrated || isPending}
        className="min-h-12 w-full rounded-md bg-ws-primary px-4 py-3 text-sm font-medium text-white transition-colors duration-150 hover:bg-ws-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-accent disabled:cursor-wait disabled:bg-white/10 disabled:text-ws-muted motion-reduce:transition-none"
      >
        {isPending ? "Mencoba Masuk" : "Masuk"}
      </button>
    </form>
  );
}
