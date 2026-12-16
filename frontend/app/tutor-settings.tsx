"use client";

import { useRef, useState, type FormEvent } from "react";
import styles from "./home.module.css";
import VoiceCalibration from "./voice-calibration";

export default function TutorSettings({
  instructions,
  onSave,
}: {
  instructions: string | null;
  onSave: (instructions: string) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState("");
  const [opened, setOpened] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function open() {
    setDraft(instructions ?? "");
    setError("");
    dialog.current?.showModal();
    setOpened(true);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave(draft);
      dialog.current?.close();
    } catch {
      setError("Could not save your tutor settings. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button className={styles.secondary} type="button" onClick={open}>
        Tutor settings
      </button>
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-labelledby="tutor-settings-title"
        onClose={() => setOpened(false)}
        onCancel={(event) => {
          if (saving) event.preventDefault();
        }}
      >
        <form className={styles.form} onSubmit={save} aria-busy={saving}>
          <h2 id="tutor-settings-title">Tutor settings</h2>
          <label>
            Custom instructions
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="For example, give me a hint before showing the answer."
              rows={5}
              readOnly={saving}
              aria-describedby="tutor-instructions-help"
            />
          </label>
          <p id="tutor-instructions-help" className={styles.hint}>
            Leave blank to clear your instructions.
          </p>
          {opened && <VoiceCalibration />}
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          <div className={styles.settingsActions}>
            <button
              className={styles.secondary}
              type="button"
              onClick={() => dialog.current?.close()}
              disabled={saving}
            >
              Cancel
            </button>
            <button className={styles.primary} type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save instructions"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
