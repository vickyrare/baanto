import type { LocationSelection } from "@/components/location-lookup-input";
import type { UserAddress } from "@/lib/firebase/user-profile";

export function contextText(selection: LocationSelection, prefix: string) {
  return selection.context.find((entry) => entry.id.startsWith(prefix))?.text ?? "";
}

export function regionCode(selection: LocationSelection) {
  const region = selection.context.find((entry) => entry.id.startsWith("region"));
  if (!region?.shortCode) {
    return region?.text ?? "";
  }

  return region.shortCode.split("-").at(-1)?.toUpperCase() ?? region.text;
}

export function countryCode(selection: LocationSelection) {
  const country = selection.context.find((entry) => entry.id.startsWith("country"));
  return country?.shortCode?.toUpperCase() ?? country?.text ?? "";
}

export function streetLine(selection: LocationSelection) {
  const firstPlaceSegment = selection.placeName.split(",")[0]?.trim() ?? "";
  const broadLocationValues = new Set(
    [
      contextText(selection, "place"),
      contextText(selection, "locality"),
      contextText(selection, "district"),
      contextText(selection, "region"),
      contextText(selection, "country"),
      contextText(selection, "postcode")
    ]
      .filter(Boolean)
      .map((value) => value.toLowerCase())
  );

  if (selection.address && selection.text) {
    return `${selection.address} ${selection.text}`;
  }

  if (firstPlaceSegment && !broadLocationValues.has(firstPlaceSegment.toLowerCase())) {
    return firstPlaceSegment;
  }

  return selection.text || firstPlaceSegment || selection.label;
}

export function addressFieldsFromLocationSelection(
  selection: LocationSelection,
  currentAddress: Pick<UserAddress, "city" | "state" | "postalCode" | "country">
) {
  return {
    street1: streetLine(selection),
    city:
      contextText(selection, "place") ||
      contextText(selection, "locality") ||
      contextText(selection, "district") ||
      currentAddress.city,
    state: regionCode(selection) || currentAddress.state,
    postalCode: contextText(selection, "postcode") || currentAddress.postalCode,
    country: countryCode(selection) || currentAddress.country
  };
}
