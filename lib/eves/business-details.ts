import { useEffect, useState } from "react";

export const BUSINESS_DETAILS_STORAGE_KEY = "eves-business-details-v1";
export const BUSINESS_DETAILS_CHANGE_EVENT = "eves-business-details-change";

export interface BusinessDetails {
  providerName: string;
  websiteUrl: string;
  address: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  customerServicePhone: string;
}

export type BusinessDetailsErrors = Partial<
  Record<keyof BusinessDetails, string>
>;

// Customer Service Phone Number is intentionally empty so the Incomplete state shows.
export const sampleBusinessDetails: BusinessDetails = {
  providerName: "DynaChrg",
  websiteUrl: "https://www.dynachrg.com",
  address: "100 Market Street, San Francisco, CA 94105",
  contactName: "Aras Raiani",
  contactEmail: "compliance@dynachrg.com",
  contactPhone: "+1 415 555 0100",
  customerServicePhone: "",
};

function validPhone(value: string) {
  return (
    /^[+()\d.\-\s]+$/.test(value) && value.replace(/\D/g, "").length >= 7
  );
}

export function validateBusinessDetails(
  details: BusinessDetails,
): BusinessDetailsErrors {
  const errors: BusinessDetailsErrors = {};
  if (!details.providerName.trim())
    errors.providerName = "Enter the charging network provider name.";
  if (!details.websiteUrl.trim()) errors.websiteUrl = "Enter the website URL.";
  else {
    try {
      if (new URL(details.websiteUrl.trim()).protocol !== "https:")
        errors.websiteUrl = "Enter a URL beginning with https://.";
    } catch {
      errors.websiteUrl = "Enter a valid URL beginning with https://.";
    }
  }
  if (!details.address.trim()) errors.address = "Enter the address.";
  if (!details.contactName.trim())
    errors.contactName = "Enter the contact name.";
  if (!details.contactEmail.trim())
    errors.contactEmail = "Enter the contact email.";
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.contactEmail.trim()))
    errors.contactEmail = "Enter a valid email address.";
  if (!details.contactPhone.trim())
    errors.contactPhone = "Enter the contact phone.";
  else if (!validPhone(details.contactPhone.trim()))
    errors.contactPhone = "Enter a valid phone number.";
  if (!details.customerServicePhone.trim())
    errors.customerServicePhone = "Enter the customer service phone number.";
  else if (!validPhone(details.customerServicePhone.trim()))
    errors.customerServicePhone = "Enter a valid phone number.";
  return errors;
}

export function isBusinessDetailsComplete(details: BusinessDetails) {
  return Object.keys(validateBusinessDetails(details)).length === 0;
}

export function readBusinessDetails(): BusinessDetails {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(BUSINESS_DETAILS_STORAGE_KEY) ?? "null",
    );
    if (parsed && typeof parsed === "object")
      return { ...sampleBusinessDetails, ...(parsed as BusinessDetails) };
  } catch {
    /* Fall back to the sample values when storage is unavailable. */
  }
  return sampleBusinessDetails;
}

export function saveBusinessDetails(details: BusinessDetails) {
  try {
    localStorage.setItem(
      BUSINESS_DETAILS_STORAGE_KEY,
      JSON.stringify(details),
    );
    window.dispatchEvent(new Event(BUSINESS_DETAILS_CHANGE_EVENT));
    return true;
  } catch {
    return false;
  }
}

export function useBusinessDetails() {
  const [details, setDetails] = useState<BusinessDetails | null>(null);
  useEffect(() => {
    const reload = () => setDetails(readBusinessDetails());
    const storage = (event: StorageEvent) => {
      if (event.key === BUSINESS_DETAILS_STORAGE_KEY) reload();
    };
    const timer = window.setTimeout(reload, 0);
    window.addEventListener(BUSINESS_DETAILS_CHANGE_EVENT, reload);
    window.addEventListener("storage", storage);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(BUSINESS_DETAILS_CHANGE_EVENT, reload);
      window.removeEventListener("storage", storage);
    };
  }, []);
  return details;
}
