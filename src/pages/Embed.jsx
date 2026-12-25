import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api';
import { Spinner } from '../components';

export default function Embed() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api(`/videos/${id}`).then(setData).catch((e) => setError(e.message));
  }, [id]);

  if (error) return <div className="embed-error">{error}</div>;
  if (!data) return <Spinner />;
  const { video } = data;
  return (
    <div className="embed-page">
      <video className="video-el" controls autoPlay playsInline poster={video.thumbnail || undefined} src={video.src} />
    </div>
  );
}
