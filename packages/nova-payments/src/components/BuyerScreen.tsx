import { cn } from '@tuwaio/nova-core';
import type { Buyer } from '@tuwaio/quasar-sdk';
import type { CheckoutError } from '@tuwaio/quasar-sdk/checkout';
import { type FormEvent, Fragment, useId, useMemo, useState } from 'react';

import { useCheckoutContext } from '../hooks/useCheckoutContext';
import type { NovaPaymentsLabels } from '../i18n';
import {
  type BuyerCollect,
  buyerFields,
  type BuyerIssue,
  buyerIssues,
  cleanBuyer,
  countryOptions,
  hasBusinessTaxId,
} from '../utils/buyer';
import { refusalOfAnyStepText } from '../utils/refusals';
import { focusRing } from './classes';
import { ChevronDownIcon } from './icons';
import { CheckBox, PrimaryButton, ScreenContent, ScreenError, ScreenFooter } from './ScreenParts';

type Values = Partial<Record<keyof Buyer, string>>;

/** The label of a field. */
const fieldLabel = (labels: NovaPaymentsLabels, name: keyof Buyer, company: boolean) =>
  name === 'name' && company
    ? labels.buyer.companyName
    : (labels.buyer[name as keyof NovaPaymentsLabels['buyer']] ?? name);

/** The message of a refused field. */
const issueText = (labels: NovaPaymentsLabels, issue: BuyerIssue) =>
  issue === 'email'
    ? labels.buyer.invalidEmail
    : issue === 'country'
      ? labels.buyer.invalidCountry
      : labels.buyer.required;

/** Why the details were not saved. The buyer is asked to check them only where Quasar found them wrong. */
const refusedText = (error: CheckoutError, labels: NovaPaymentsLabels, merchant: string) => {
  const { code, status = 400 } = error;
  const ofAnyStep = refusalOfAnyStepText(error, labels, merchant);
  if (ofAnyStep !== null) return ofAnyStep;
  if (code === 'request_failed') return labels.pay.noAnswer;
  return status === 400 ? labels.buyer.refused : labels.error.generic;
};

/** Fields on two columns from 640 px; the others take the whole row. */
const HALF_WIDTH = new Set<keyof Buyer>(['postalCode', 'city', 'taxId', 'registrationNumber']);
// On a page the screen has the room for these side by side too, when its area is wide enough
const PAGE_HALF_WIDTH = new Set<keyof Buyer>(['name', 'country', 'addressLine1', 'addressLine2']);

/** Inputs keep a 3:1 border against the page (WCAG 1.4.11); the focused one turns to the accent. */
const inputClass = (invalid: boolean) =>
  cn(
    'novapay:h-10 novapay:w-full novapay:rounded-[var(--tuwa-rounded-corners)] novapay:border novapay:bg-[var(--tuwa-bg-primary)] novapay:px-3 novapay:text-[13px] novapay:text-[var(--tuwa-text-primary)] novapay:transition-colors novapay:focus:border-[var(--tuwa-text-accent)]',
    invalid
      ? 'novapay:border-[var(--tuwa-error-icon)]'
      : 'novapay:border-[var(--tuwa-text-secondary)] novapay:hover:border-[var(--tuwa-text-primary)]',
    focusRing,
  );

/**
 * The buyer details step, shown when the merchant's settings ask for the buyer and the invoice was issued without
 * them: the email, then a company invoice on request (a card under the email), then the details — the name, the
 * country, the address, and for a company its tax ID, which one in the United States or its territories may leave
 * empty. The fields carry `autocomplete` tokens (WCAG 1.3.5), errors are tied to their fields and announced, and the
 * invoice document is issued once the details are taken.
 *
 * @returns The buyer details step.
 */
export function BuyerScreen() {
  const { checkout, state, store, labels, locale, display } = useCheckoutContext();
  const [values, setValues] = useState<Values>({});
  const [company, setCompany] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState(false);
  const id = useId();
  const countries = useMemo(() => countryOptions(locale), [locale]);
  if (!checkout || checkout.buyer.collect === 'off') return null;

  const collect = checkout.buyer.collect as BuyerCollect;
  const fields = buyerFields(collect, company, values.country);
  const issues = buyerIssues(values, collect, company);
  const set = (name: keyof Buyer, value: string) => setValues((current) => ({ ...current, [name]: value }));

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (Object.keys(issues).length > 0) {
      document.getElementById(`${id}-${Object.keys(issues)[0]}`)?.focus();
      return;
    }
    setSending(true);
    // Only what the form shows: company details typed before the box was unticked were printed on the invoice
    await store.getState().setBuyer(cleanBuyer(values, fields), { company });
    setSending(false);
  };

  return (
    <form
      noValidate
      onSubmit={(event) => void onSubmit(event)}
      className="novapay:flex novapay:flex-1 novapay:flex-col"
    >
      <ScreenContent title={labels.buyer.title} subtitle={labels.buyer.subtitle}>
        <div className="novapay:grid novapay:grid-cols-1 novapay:gap-x-3 novapay:gap-y-3.5 novapay:pt-1 novapay:sm:grid-cols-2">
          {fields.map((field, index) => {
            const inputId = `${id}-${field.name}`;
            const issue = submitted ? issues[field.name] : undefined;
            const hint =
              field.name === 'taxId' && !hasBusinessTaxId(values.country) ? labels.buyer.taxIdHintUs : undefined;
            const describedBy =
              [hint && `${inputId}-hint`, issue && `${inputId}-error`].filter(Boolean).join(' ') || undefined;
            const input =
              field.type === 'country' ? (
                <div className="novapay:relative">
                  <select
                    id={inputId}
                    autoComplete={field.autoComplete}
                    required={field.required}
                    aria-invalid={Boolean(issue)}
                    aria-describedby={describedBy}
                    value={values.country ?? ''}
                    onChange={(event) => set('country', event.target.value)}
                    className={cn(
                      inputClass(Boolean(issue)),
                      'novapay:cursor-pointer novapay:appearance-none novapay:pr-9',
                      !values.country && 'novapay:text-[var(--tuwa-text-secondary)]',
                    )}
                  >
                    <option value="">{labels.buyer.chooseCountry}</option>
                    {countries.map((country) => (
                      <option key={country.code} value={country.code}>
                        {country.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDownIcon
                    aria-hidden
                    className="novapay:pointer-events-none novapay:absolute novapay:top-1/2 novapay:right-3 novapay:h-4 novapay:w-4 novapay:-translate-y-1/2 novapay:text-[var(--tuwa-text-secondary)]"
                  />
                </div>
              ) : (
                <input
                  id={inputId}
                  type={field.type}
                  autoComplete={field.autoComplete}
                  required={field.required}
                  aria-invalid={Boolean(issue)}
                  aria-describedby={describedBy}
                  value={values[field.name] ?? ''}
                  onChange={(event) => set(field.name, event.target.value)}
                  className={inputClass(Boolean(issue))}
                />
              );
            return (
              <Fragment key={field.name}>
                <div
                  className={cn(
                    'novapay:flex novapay:flex-col novapay:gap-1.5',
                    // A field with a hint takes the whole row: half of one would make three lines of the hint
                    (!HALF_WIDTH.has(field.name) || hint) &&
                      (display === 'page' && PAGE_HALF_WIDTH.has(field.name)
                        ? 'novapay:sm:@max-[519px]:col-span-2'
                        : 'novapay:sm:col-span-2'),
                  )}
                >
                  <label
                    htmlFor={inputId}
                    className="novapay:text-xs novapay:font-medium novapay:text-[var(--tuwa-text-primary)]"
                  >
                    {fieldLabel(labels, field.name, company)}
                    {/* Beside the name: the field itself says it is required to a screen reader */}
                    {field.required && (
                      <span aria-hidden="true" className="novapay:text-[var(--tuwa-error-text)]">
                        {' '}
                        *
                      </span>
                    )}
                    {!field.required && (
                      <span className="novapay:font-normal novapay:text-[var(--tuwa-text-secondary)]">
                        {' '}
                        ({labels.buyer.optional})
                      </span>
                    )}
                  </label>
                  {input}
                  {hint && (
                    <span
                      id={`${inputId}-hint`}
                      className="novapay:text-[11px] novapay:text-[var(--tuwa-text-secondary)]"
                    >
                      {hint}
                    </span>
                  )}
                  {issue && (
                    <span id={`${inputId}-error`} className="novapay:text-[11px] novapay:text-[var(--tuwa-error-text)]">
                      {issueText(labels, issue)}
                    </span>
                  )}
                </div>
                {/* The company invoice right under the email: it decides which details follow */}
                {index === 0 && checkout.buyer.companyInvoice && (
                  <label
                    className={cn(
                      'novapay:flex novapay:cursor-pointer novapay:items-center novapay:gap-2.5 novapay:rounded-[var(--tuwa-rounded-corners)] novapay:border novapay:px-3 novapay:py-2.5 novapay:text-[13px] novapay:transition-colors novapay:sm:col-span-2',
                      // As the option cards: one border width, the choice adds a ring, nothing moves
                      company
                        ? 'novapay:border-[var(--tuwa-text-accent)] novapay:bg-[var(--tuwa-bg-primary)] novapay:ring-1 novapay:ring-[var(--tuwa-text-accent)]'
                        : 'novapay:border-[var(--tuwa-border-primary)] novapay:bg-[var(--tuwa-bg-secondary)] novapay:hover:border-[var(--tuwa-border-strong)]',
                    )}
                  >
                    <CheckBox checked={company} onChange={(event) => setCompany(event.target.checked)} />
                    <span className="novapay:font-semibold">{labels.buyer.companyInvoice}</span>
                  </label>
                )}
              </Fragment>
            );
          })}
        </div>
        {/* What Quasar answers is in English: the buyer reads the language of the checkout */}
        {state.error && state.phase === 'buyer' && (
          <ScreenError>{refusedText(state.error, labels, checkout.merchant.name)}</ScreenError>
        )}
      </ScreenContent>
      <ScreenFooter>
        <PrimaryButton type="submit" busy={sending}>
          {labels.buyer.continue}
        </PrimaryButton>
      </ScreenFooter>
    </form>
  );
}
