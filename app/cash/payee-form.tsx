"use client";

import { rampFieldValid, type RampField } from "@pollar/core";
import { useId, useState } from "react";
import { useCopy } from "@/app/copy";
import { BUTTON, BUTTON_SHAPE } from "@/app/first/button-look";
import { INPUT } from "@/app/ui/primitives";
import type { Payee } from "@/lib/cash-payee";
import type { Copy } from "@/lib/i18n";

type Words = Copy["cash"]["flow"]["payee"];
const own = (words: Record<string, string>, key: string): string | undefined => (Object.hasOwn(words, key) ? words[key] : undefined);

/** The name of a field in the page's language. One that this app does not know keeps Pollar's. */
export const fieldName = (field: RampField, t: Words): string => own(t.fields, field.key) ?? field.label;
const optionName = (label: string, t: Words): string => own(t.options, label.trim().toLowerCase()) ?? label;

/** What was chosen or typed in a field, as somebody reads it. */
export function shownValue(field: RampField, payee: Payee, t: Words): string {
  const value = payee[field.key] ?? "";
  const option = field.options?.find((one) => one.value === value);
  return option === undefined ? value : optionName(option.label, t);
}

/** Whether what is in a field can go to Pollar. An option that is no longer offered cannot. */
export function fits(field: RampField, payee: Payee): boolean {
  const value = (payee[field.key] ?? "").trim();
  if (!rampFieldValid(field, value)) return false;
  return value === "" || field.type !== "select" || (field.options ?? []).some((one) => one.value === value);
}

/** Of everything that was typed, what these fields ask for, and only what has something in it. */
export const payeeFor = (fields: readonly RampField[], payee: Payee): Payee => Object.fromEntries(fields.map(({ key }) => [key, (payee[key] ?? "").trim()]).filter(([, value]) => value !== ""));

interface Form {
  fields: RampField[];
  payee: Payee;
  onChange: (key: string, value: string) => void;
}

/** Who is paid, with the fields that the price asks for and no others. */
export function PayeeForm({ fields, payee, onChange }: Form) {
  return (
    <div className="flex flex-col gap-4">
      {fields.map((field) => <Field key={field.key} field={field} payee={payee} fields={fields} onChange={(value) => onChange(field.key, value)} />)}
    </div>
  );
}

const KEYBOARD: Partial<Record<string, "numeric">> = { bankAccount: "numeric" };
/** From this many options on, a list is looked through by typing. */
const LONG = 7;
const BOX = `${INPUT} min-w-0 aria-invalid:border-danger`;

function Field({ field, fields, payee, onChange }: { field: RampField; fields: RampField[]; payee: Payee; onChange: (value: string) => void }) {
  const t = useCopy().copy.cash.flow.payee;
  const id = useId();
  const [left, setLeft] = useState(false);
  const value = payee[field.key] ?? "";
  const wrong = left && value.trim() !== "" && !fits(field, payee);
  const label = `${fieldName(field, t)}${field.optional ? ` (${t.optional})` : ""}`;
  const options = field.options ?? [];
  const shared = { id, "data-testid": `payee-${field.key}`, "aria-invalid": wrong || undefined, "aria-describedby": wrong ? `${id}-wrong` : undefined };
  const from = fields.find(({ key }) => key === field.placeholderFrom);
  const example = from?.options?.find((one) => one.value === payee[from.key])?.placeholder ?? field.placeholder;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-small font-medium">{label}</label>
      {field.type !== "select" ? (
        <input {...shared} type={field.type} inputMode={KEYBOARD[field.key]} autoComplete="off" spellCheck={false} placeholder={example} value={value} onChange={(event) => onChange(event.target.value)} onBlur={() => setLeft(true)} className={BOX} />
      ) : options.length < LONG ? (
        <select {...shared} value={value} onChange={(event) => onChange(event.target.value)} className={BOX}>
          <option value="" disabled>{t.choose}</option>
          {options.map((one) => <option key={one.value} value={one.value}>{optionName(one.label, t)}</option>)}
        </select>
      ) : (
        <SearchSelect {...shared} name={fieldName(field, t)} options={options} value={value} onChange={onChange} />
      )}
      {wrong ? <p id={`${id}-wrong`} role="alert" className="text-note text-danger">{own(t.wrong, field.key) ?? t.wrong.any}</p> : null}
    </div>
  );
}

/** Without accents or capitals: "nacion" finds "Nación". */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

interface Search {
  id: string;
  name: string;
  options: Array<{ value: string; label: string }>;
  value: string;
  onChange: (value: string) => void;
  "data-testid": string;
}

/** A long list, looked through by typing. It opens in its place and not over the page, where the sheet would cut it. */
function SearchSelect({ id, name, options, value, onChange, ...rest }: Search) {
  const t = useCopy().copy.cash.flow.payee;
  /** What is being looked for. null while the list is closed. */
  const [text, setText] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const chosen = options.find((one) => one.value === value)?.label ?? "";
  const found = text === null ? [] : options.filter(({ label }) => plain(label).includes(plain(text.trim())));
  const list = `${id}-list`;
  const choose = (one: { value: string } | undefined) => {
    if (one === undefined) return;
    onChange(one.value);
    setText(null);
  };
  const look = (next: string) => {
    setText(next);
    setAt(0);
  };
  return (
    <div className="flex min-w-0 flex-col">
      <input
        {...rest}
        id={id}
        role="combobox"
        aria-expanded={text !== null}
        aria-controls={list}
        aria-autocomplete="list"
        aria-activedescendant={found.length > 0 ? `${list}-${at}` : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={t.search}
        value={text ?? chosen}
        onFocus={() => look("")}
        onClick={() => text === null && look("")}
        onBlur={() => setText(null)}
        onChange={(event) => look(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (text === null) return look("");
            setAt((now) => Math.max(0, Math.min(found.length - 1, now + (event.key === "ArrowDown" ? 1 : -1))));
          } else if (event.key === "Enter" && text !== null) {
            event.preventDefault();
            choose(found[at]);
          } else if (event.key === "Escape" && text !== null) {
            // Only the list closes, not the sheet.
            event.preventDefault();
            event.stopPropagation();
            setText(null);
          }
        }}
        className={BOX}
      />
      {text === null ? null : (
        <ul id={list} role="listbox" aria-label={name} className="max-h-52 overflow-y-auto border border-t-0 border-edge bg-surface">
          {found.length === 0 ? <li className="px-3 py-2.5 text-small text-muted">{t.noMatch}</li> : null}
          {found.map((one, index) => (
            <li
              key={one.value}
              ref={index === at ? (row) => row?.scrollIntoView?.({ block: "nearest" }) : undefined}
              id={`${list}-${index}`}
              role="option"
              aria-selected={one.value === value}
              // The field keeps the keyboard until the press has chosen.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(one)}
              className={`flex min-h-11 cursor-pointer items-center break-words border-b border-line px-3 py-2 text-small last:border-b-0 hover:bg-desk ${index === at ? "bg-desk" : ""} ${one.value === value ? "font-semibold" : ""}`}
            >
              {one.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface Keeping {
  /** Whether they are to be kept once the order is made. */
  on: boolean;
  set: (on: boolean) => void;
  /** Whether this browser has them now. */
  kept: boolean;
  forget: () => void;
}

/** The choice to keep them here, which nobody makes for the visitor, and the way to undo it. */
export function Remember({ on, set, kept, forget }: Keeping) {
  const t = useCopy().copy.cash.flow.payee;
  return (
    <div className="flex flex-col gap-2 border border-line p-3">
      <label className="flex min-h-9 cursor-pointer items-start gap-2.5 text-small font-medium leading-[1.4]">
        <input type="checkbox" data-testid="payee-remember" checked={on} onChange={(event) => set(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-(--primary)" />
        {t.remember}
      </label>
      <p className="text-note leading-[1.45] text-muted">{t.rememberNote}</p>
      {kept ? <ForgetButton forget={forget} /> : null}
    </div>
  );
}

export function ForgetButton({ forget }: { forget: () => void }) {
  const t = useCopy().copy.cash.flow.payee;
  return (
    <button type="button" data-testid="payee-forget" onClick={forget} className={`${BUTTON_SHAPE} ${BUTTON.quiet}`}>{t.forget}</button>
  );
}
