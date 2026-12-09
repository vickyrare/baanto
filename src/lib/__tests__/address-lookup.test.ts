import { describe, expect, it } from "vitest";
import type { LocationSelection } from "@/components/location-lookup-input";
import { addressFieldsFromLocationSelection, streetLine } from "@/lib/address-lookup";

function selection(overrides: Partial<LocationSelection>): LocationSelection {
  return {
    label: "Jamshed Road, Karachi, Sindh, Pakistan",
    text: "Karachi",
    address: "",
    placeName: "Jamshed Road, Karachi, Sindh, Pakistan",
    context: [
      { id: "place.1", text: "Karachi" },
      { id: "region.1", text: "Sindh" },
      { id: "country.1", text: "Pakistan", shortCode: "pk" }
    ],
    ...overrides
  };
}

describe("address lookup helpers", () => {
  it("uses the first place-name segment for named roads when Mapbox text is broad", () => {
    expect(streetLine(selection({}))).toBe("Jamshed Road");
  });

  it("fills shipping address fields from a worldwide Mapbox selection", () => {
    expect(
      addressFieldsFromLocationSelection(selection({}), {
        city: "",
        state: "",
        postalCode: "",
        country: "AU"
      })
    ).toEqual({
      street1: "Jamshed Road",
      city: "Karachi",
      state: "Sindh",
      postalCode: "",
      country: "PK"
    });
  });

  it("keeps house-number address results as a single street line", () => {
    expect(
      streetLine(
        selection({
          text: "Apple Park Way",
          address: "1",
          placeName: "1 Apple Park Way, Cupertino, California 95014, United States"
        })
      )
    ).toBe("1 Apple Park Way");
  });
});
