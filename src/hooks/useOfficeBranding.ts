import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "../lib/api.ts";
import { WASIT_DATA_MUTATED_EVENT, type DataMutationDetail } from "../lib/syncEvents.ts";
import type { OfficeProfile } from "../shared/types.ts";

export const WASIT_OFFICE_BRANDING_EVENT = "wasit:office-branding-updated";

export interface OfficeBrandingState {
  nameAr: string;
  nameEn: string;
  logoDataUrl: string | null;
  stampDataUrl: string | null;
  managerName: string | null;
  managerSignatureDataUrl: string | null;
  phone: string | null;
  email: string | null;
  addressAr: string | null;
  addressEn: string | null;
  licenseNumber: string | null;
  crNumber: string | null;
}

const DEFAULT_BRANDING: OfficeBrandingState = {
  nameAr: "مكتب وسيط التعاون للاستقدام",
  nameEn: "WASIT Al-Taawun Recruitment",
  logoDataUrl: null,
  stampDataUrl: null,
  managerName: null,
  managerSignatureDataUrl: null,
  phone: null,
  email: null,
  addressAr: null,
  addressEn: null,
  licenseNumber: null,
  crNumber: null,
};

let cachedBranding: OfficeBrandingState = { ...DEFAULT_BRANDING };

export function extractOfficeBranding(office?: Partial<OfficeProfile> | null): OfficeBrandingState {
  if (!office) return cachedBranding;
  return {
    nameAr: office.nameAr || DEFAULT_BRANDING.nameAr,
    nameEn: office.nameEn || DEFAULT_BRANDING.nameEn,
    logoDataUrl: office.logoDataUrl ?? null,
    stampDataUrl: office.stampDataUrl ?? null,
    managerName: office.managerName ?? null,
    managerSignatureDataUrl: office.managerSignatureDataUrl ?? null,
    phone: office.phone ?? null,
    email: office.email ?? null,
    addressAr: office.addressAr ?? null,
    addressEn: office.addressEn ?? null,
    licenseNumber: office.licenseNumber ?? null,
    crNumber: office.crNumber ?? null,
  };
}

export function publishOfficeBrandingUpdate(office?: Partial<OfficeProfile> | null): void {
  if (office) {
    cachedBranding = extractOfficeBranding(office);
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(WASIT_OFFICE_BRANDING_EVENT, { detail: cachedBranding }));
  }
}

export function useOfficeBranding(initialOffice?: Partial<OfficeProfile> | null): OfficeBrandingState {
  const [branding, setBranding] = useState<OfficeBrandingState>(() => {
    if (initialOffice) {
      cachedBranding = extractOfficeBranding(initialOffice);
    }
    return cachedBranding;
  });

  useEffect(() => {
    if (initialOffice) {
      const next = extractOfficeBranding(initialOffice);
      cachedBranding = next;
      setBranding(next);
    }
  }, [
    initialOffice?.nameAr,
    initialOffice?.nameEn,
    initialOffice?.logoDataUrl,
    initialOffice?.stampDataUrl,
    initialOffice?.managerName,
    initialOffice?.managerSignatureDataUrl,
    initialOffice?.phone,
    initialOffice?.email,
    initialOffice?.addressAr,
    initialOffice?.addressEn,
    initialOffice?.licenseNumber,
    initialOffice?.crNumber,
  ]);

  const refreshFromServer = useCallback(async () => {
    try {
      const res = await apiRequest<{ office: OfficeProfile }>("/office", { skipOfflineCache: true });
      if (res?.office) {
        const next = extractOfficeBranding(res.office);
        cachedBranding = next;
        setBranding(next);
      }
    } catch {
      // Ignore if unauthenticated (e.g. login/lock screen)
    }
  }, []);

  useEffect(() => {
    const onLocalBrandUpdate = (e: Event) => {
      const custom = e as CustomEvent<OfficeBrandingState>;
      if (custom.detail) {
        cachedBranding = custom.detail;
        setBranding(custom.detail);
      }
    };
    const onDataMutated = (e: Event) => {
      const detail = (e as CustomEvent<DataMutationDetail>).detail;
      if (detail?.path?.includes("/office")) {
        void refreshFromServer();
      }
    };
    window.addEventListener(WASIT_OFFICE_BRANDING_EVENT, onLocalBrandUpdate);
    window.addEventListener(WASIT_DATA_MUTATED_EVENT, onDataMutated);
    return () => {
      window.removeEventListener(WASIT_OFFICE_BRANDING_EVENT, onLocalBrandUpdate);
      window.removeEventListener(WASIT_DATA_MUTATED_EVENT, onDataMutated);
    };
  }, [refreshFromServer]);

  return branding;
}

