type AddressLinksProps = {
  address?: string;
  recipient?: string;
  phone?: string;
  matchedAddress?: string;
  matchedLabel?: string;
  naver?: string;
  kakao?: string;
};

export function AddressLinks({ address, recipient, phone, matchedAddress, matchedLabel, naver, kakao }: AddressLinksProps) {
  const shown = (matchedAddress || address || "").trim();
  const owner = (recipient || "").trim();
  const tel = (phone || "").trim();
  if (!shown && !owner && !tel) return null;
  return (
    <div className="address-block">
      {owner ? <span className="row-sub">ID egasi: {owner}</span> : null}
      {tel ? <span className="row-sub">Tel: {tel}</span> : null}
      {shown ? <span className="row-sub">Manzil: {shown}</span> : null}
      {matchedAddress && address && matchedAddress !== address ? (
        <span className="row-sub">Chekdagi manzil: {address}{matchedLabel ? ` · ${matchedLabel}` : ""}</span>
      ) : null}
      <div className="address-maps">
        {naver ? (
          <a className="map-link" href={naver} target="_blank" rel="noreferrer">
            Naver xarita
          </a>
        ) : null}
        {kakao ? (
          <a className="map-link" href={kakao} target="_blank" rel="noreferrer">
            Kakao xarita
          </a>
        ) : null}
      </div>
    </div>
  );
}
