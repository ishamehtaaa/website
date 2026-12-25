export const pictureUrl = (id: number) => `/api/pictures/${id}`;

// A post's or an update's pictures: one shows whole, several make a grid of
// squares, each opening the whole picture.
export function PictureGrid({ ids }: { ids: number[] }) {
  if (!ids.length) return null;
  if (ids.length === 1) return <img className="thought-picture" src={pictureUrl(ids[0])} alt="" />;
  return (
    <div className="picture-grid">
      {ids.map((id, i) => (
        <a key={id} href={pictureUrl(id)} target="_blank" rel="noopener" aria-label={`open picture ${i + 1} of ${ids.length}`}>
          <img src={pictureUrl(id)} alt="" loading="lazy" />
        </a>
      ))}
    </div>
  );
}
