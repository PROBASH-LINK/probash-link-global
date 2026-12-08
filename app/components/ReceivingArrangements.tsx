import { LocalText } from "./Language";

export type ArrivalArrangements = {
  pickup: string | null;
  accommodation: string | null;
  emergencyPhone: string | null;
};

export function ReceivingArrangements({ details }: { details?: ArrivalArrangements | null }) {
  if (!details || !(details.pickup || details.accommodation || details.emergencyPhone)) return null;

  return <dl>
    {details.pickup && <><dt><LocalText value="Airport pickup and transport" /></dt><dd>{details.pickup}</dd></>}
    {details.accommodation && <><dt><LocalText value="Arrival accommodation" /></dt><dd>{details.accommodation}</dd></>}
    {details.emergencyPhone && <><dt><LocalText value="Emergency business phone" /></dt>
      <dd><a href={"tel:" + details.emergencyPhone}>{details.emergencyPhone}</a></dd></>}
  </dl>;
}
