"use client";

/**
 * The steps of an order that only Pollar's own windows do: who somebody is, how
 * a wallet is recovered, and a transaction that this device could not read
 * whole. They open over the page, one at a time, and close back to our screens.
 */
import "@pollar/react/styles.css";
import type { PendingConfirmation, PollarClient } from "@pollar/core";
import { KycModal, PollarProvider, ProviderRegistrationModal, RegistryCheckModal, RequirementFormModal, usePollar } from "@pollar/react";
import { useEffect, useRef, useState } from "react";
import { useCopy } from "@/app/copy";
import { pollarAsksItself } from "@/app/first/agreed";
import { pollarMainnetClient } from "@/app/pollar-mainnet-client";
import type { PollarTask } from "./ramp";
import look from "./cash.module.css";

/** `onOver`: whether the step was finished, as far as the window says. */
interface Window {
  task: PollarTask;
  onOver: (finished: boolean) => void;
}

export default function PollarWindow({ apiKey, ...rest }: Window & { apiKey: string }) {
  const { locale } = useCopy();
  const [client] = useState<PollarClient>(() => pollarMainnetClient(apiKey));
  useEffect(() => {
    const ended = pollarAsksItself();
    let waiting: PendingConfirmation[] = [];
    const stop = client.onConfirmationRequest((pending) => (waiting = pending));
    return () => {
      stop();
      // What was asked here and not answered is a no: it must not wait to be taken for the next operation of the app.
      waiting.forEach((one) => one.reject());
      ended();
    };
  }, [client]);
  return (
    <div className={look.pollar}>
      <PollarProvider client={client} language={locale}>
        {rest.task.kind === "verify" ? <Verify requirement={rest.task.requirement} onOver={rest.onOver} /> : <Opened {...rest} />}
      </PollarProvider>
    </div>
  );
}

function Verify({ requirement, onOver }: { requirement: Extract<PollarTask, { kind: "verify" }>["requirement"]; onOver: (finished: boolean) => void }) {
  const { locale } = useCopy();
  // Data that the registry refused can be verified by another way, which is the identity step.
  const [other, setOther] = useState<string | null>(null);
  const shared = { language: locale, progress: { position: requirement.completed + 1, total: requirement.total }, onClose: () => onOver(false) };
  const done = () => onOver(true);
  if (other === null && requirement.type === "FORM") return <RequirementFormModal formId={requirement.optionId} {...shared} onSubmitted={done} />;
  if (other === null && requirement.type === "REGISTRY_CHECK") return <RegistryCheckModal optionId={requirement.optionId} {...shared} onApproved={done} onVerifyAgain={setOther} />;
  if (requirement.type === "PROVIDER_REGISTRATION") return <ProviderRegistrationModal corridorId={requirement.corridorId} {...shared} onRegistered={done} />;
  return <KycModal country="BO" corridorId={requirement.corridorId} providerId={other ?? requirement.optionId} language={locale} onClose={shared.onClose} onApproved={done} />;
}

const LOOK_EVERY_MS = 300;

/** The two windows that Pollar's provider keeps, and can open by itself. It does not say when one closes, so the page is looked at. */
function Opened({ task, onOver }: Window) {
  const { openCosignModal, openRecoveryModal } = usePollar();
  const now = useRef({ openCosignModal, openRecoveryModal, onOver });
  useEffect(() => {
    now.current = { openCosignModal, openRecoveryModal, onOver };
  });
  useEffect(() => {
    if (task.kind === "approve") now.current.openCosignModal();
    else now.current.openRecoveryModal();
    let seen = false;
    const timer = setInterval(() => {
      const open = document.querySelector(".pollar-overlay") !== null;
      if (seen && !open) now.current.onOver(true);
      seen ||= open;
    }, LOOK_EVERY_MS);
    return () => clearInterval(timer);
  }, [task.kind]);
  return null;
}
