"use client";

import { useState } from "react";
import { Archive, ArrowLeft, Mail } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import styles from "./regulatory.module.css";

export interface ReportDeliverySelection {
  email: boolean;
  saveToArchive: boolean;
  subject: string;
  recipients: string[];
}

export function ReportEmailDialog({
  onClose,
  onSubmit,
  agency,
  format,
  periodLabel,
  defaultSubject,
  defaultRecipients = [],
  reports = [],
  days,
  attachmentName,
  summaryTitle,
  archiveMode = false,
  allowArchive = true,
}: {
  onClose: () => void;
  onSubmit: (selection: ReportDeliverySelection) => void;
  agency: string;
  format: string;
  periodLabel: string;
  defaultSubject: string;
  defaultRecipients?: string[];
  reports?: string[];
  days?: number;
  attachmentName?: string;
  summaryTitle?: string;
  archiveMode?: boolean;
  allowArchive?: boolean;
}) {
  const [email, setEmail] = useState(true);
  const [saveToArchive, setSaveToArchive] = useState(allowArchive);
  const [subject, setSubject] = useState(defaultSubject);
  const [recipientsText, setRecipientsText] = useState(
    defaultRecipients.join(", "),
  );
  const [preview, setPreview] = useState(false);
  const recipients = recipientsText
    .split(/[,\n;]/)
    .map((recipient) => recipient.trim())
    .filter(Boolean);
  const noDelivery = !email && !saveToArchive;
  const missingRecipient = email && !recipients.length;
  const invalidRecipients = email
    ? recipients.filter(
        (recipient) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient),
      )
    : [];

  function submit() {
    onSubmit({ email, saveToArchive, subject, recipients });
    onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className={styles.emailDialog}>
        <DialogHeader>
          <DialogTitle>
            {preview
              ? "Delivery preview"
              : archiveMode
                ? "Email archived report"
                : "Email report preview"}
          </DialogTitle>
          <DialogDescription>
            {preview
              ? archiveMode
                ? "Confirm the archived report email."
                : "Confirm how this generated report will be delivered."
              : allowArchive
                ? "Choose email delivery, archive storage, or both."
                : "Review the email subject and recipients before delivery."}
          </DialogDescription>
        </DialogHeader>
        <div className={styles.emailSummary}>
          {summaryTitle ? (
            <>
              <strong>{summaryTitle}</strong> ·{" "}
              <strong>{format === "xlsx" ? "Excel" : "CSV"}</strong>
            </>
          ) : (
            <>
              Agency: <strong>{agency}</strong> · Export type:{" "}
              <strong>{format === "xlsx" ? "Excel" : "CSV"}</strong>
            </>
          )}
          <br />
          {periodLabel}
          {days !== undefined && (
            <>
              {" · "}
              {days} {days === 1 ? "day" : "days"}
            </>
          )}
          {reports.length > 0 && (
            <>
              <br />
              Reports: <strong>{reports.join(", ")}</strong>
            </>
          )}
        </div>

        {preview ? (
          <>
            <dl className={styles.deliveryPreview}>
              {archiveMode ? (
                <>
                  <div>
                    <dt>Subject</dt>
                    <dd>{subject || "Generated regulatory report"}</dd>
                  </div>
                  <div>
                    <dt>Recipients</dt>
                    <dd>{recipients.join(", ")}</dd>
                  </div>
                  <div>
                    <dt>Attachment</dt>
                    <dd>{attachmentName}</dd>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <dt>Email</dt>
                    <dd>{email ? "Yes" : "No"}</dd>
                  </div>
                  {email && (
                    <>
                      <div>
                        <dt>Subject</dt>
                        <dd>{subject || "Generated regulatory report"}</dd>
                      </div>
                      <div>
                        <dt>Recipients</dt>
                        <dd>{recipients.join(", ")}</dd>
                      </div>
                    </>
                  )}
                </>
              )}
              {allowArchive && (
                <div>
                  <dt>Save to Archive</dt>
                  <dd>{saveToArchive ? "Yes" : "No"}</dd>
                </div>
              )}
            </dl>
            <div className={styles.emailActions}>
              <Button variant="outline" onClick={() => setPreview(false)}>
                <ArrowLeft size={15} />
                Back
              </Button>
              <Button onClick={submit}>
                <Mail size={15} />
                {archiveMode ? "Send email" : "Confirm delivery"}
              </Button>
            </div>
          </>
        ) : (
          <>
            {allowArchive && (
              <div className={styles.deliveryChoices}>
                <label>
                  <Checkbox
                    checked={email}
                    onCheckedChange={(checked) => setEmail(checked === true)}
                  />
                  <Mail size={16} aria-hidden="true" />
                  Email
                </label>
                <label>
                  <Checkbox
                    checked={saveToArchive}
                    onCheckedChange={(checked) =>
                      setSaveToArchive(checked === true)
                    }
                  />
                  <Archive size={16} aria-hidden="true" />
                  Save to Archive
                </label>
              </div>
            )}
            {email && (
              <>
                <div className={styles.field}>
                  <label htmlFor="email-report-subject">Subject</label>
                  <Input
                    id="email-report-subject"
                    value={subject}
                    maxLength={120}
                    onChange={(event) => setSubject(event.target.value)}
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor="report-email-recipients">Recipients</label>
                  <Input
                    id="report-email-recipients"
                    value={recipientsText}
                    onChange={(event) => setRecipientsText(event.target.value)}
                    placeholder="name@example.com, team@example.com"
                    aria-describedby={
                      missingRecipient || invalidRecipients.length
                        ? "email-delivery-selection"
                        : undefined
                    }
                  />
                </div>
              </>
            )}
            {(noDelivery || missingRecipient || invalidRecipients.length > 0) && (
              <p
                className={styles.emailValidation}
                id="email-delivery-selection"
                role="alert"
              >
                {noDelivery
                  ? "Select Email or Save to Archive"
                  : missingRecipient
                    ? "Add at least one recipient"
                    : "Enter valid email addresses separated by commas"}
              </p>
            )}
            <div className={styles.emailActions}>
              <Button variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button
                disabled={
                  noDelivery || missingRecipient || invalidRecipients.length > 0
                }
                onClick={() => (email ? setPreview(true) : submit())}
              >
                {email ? <Mail size={15} /> : <Archive size={15} />}
                {email ? "Preview delivery" : "Save to Archive"}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
