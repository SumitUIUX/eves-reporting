"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  saveBusinessDetails,
  useBusinessDetails,
  validateBusinessDetails,
  type BusinessDetails as Details,
  type BusinessDetailsErrors,
} from "@/lib/eves/business-details";

const fields: {
  key: keyof Details;
  label: string;
  type: string;
}[] = [
  { key: "providerName", label: "Charging Network Provider Name", type: "text" },
  { key: "websiteUrl", label: "Website URL", type: "url" },
  { key: "address", label: "Address", type: "text" },
  { key: "contactName", label: "Contact Name", type: "text" },
  { key: "contactEmail", label: "Contact Email", type: "email" },
  { key: "contactPhone", label: "Contact Phone", type: "tel" },
  {
    key: "customerServicePhone",
    label: "Customer Service Phone Number",
    type: "tel",
  },
];

export function BusinessDetails() {
  const saved = useBusinessDetails();
  if (!saved) return null;
  return <BusinessDetailsForm saved={saved} />;
}

function BusinessDetailsForm({ saved }: { saved: Details }) {
  const [draft, setDraft] = useState<Details>(saved);
  const [errors, setErrors] = useState<BusinessDetailsErrors>({});

  function change(key: keyof Details, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  }

  function save(event: React.FormEvent) {
    event.preventDefault();
    const found = validateBusinessDetails(draft);
    setErrors(found);
    if (Object.keys(found).length) return;
    const trimmed = Object.fromEntries(
      Object.entries(draft).map(([key, value]) => [key, value.trim()]),
    ) as unknown as Details;
    if (!saveBusinessDetails(trimmed)) {
      toast.error("Business details could not be saved. Please try again.");
      return;
    }
    setDraft(trimmed);
    toast.success("Business details saved.");
  }

  function cancel() {
    setDraft(saved);
    setErrors({});
  }

  return (
    <form onSubmit={save} noValidate aria-labelledby="business-details-title">
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">
            <h1 id="business-details-title">Business Details</h1>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="form-grid">
            {fields.map((field) => {
              const id = `business-${field.key}`;
              const error = errors[field.key];
              return (
                <div
                  key={field.key}
                  className={`form-field ${field.key === "address" ? "full" : ""}`}
                >
                  <label htmlFor={id}>
                    {field.label} <span className="text-primary">*</span>
                  </label>
                  <Input
                    id={id}
                    type={field.type}
                    value={draft[field.key]}
                    required
                    aria-invalid={!!error || undefined}
                    aria-describedby={error ? `${id}-error` : undefined}
                    onChange={(event) => change(field.key, event.target.value)}
                  />
                  {error && (
                    <p id={`${id}-error`} role="alert" className="form-error">
                      {error}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </CardContent>
        <CardFooter className="justify-end gap-2">
          <Button type="button" variant="outline" onClick={cancel}>
            Cancel
          </Button>
          <Button type="submit">Save</Button>
        </CardFooter>
      </Card>
    </form>
  );
}
