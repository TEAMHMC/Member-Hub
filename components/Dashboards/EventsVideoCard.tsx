import React, { useState } from 'react';
import { Play } from 'lucide-react';

// The Event Finder video (34 seconds, youtu.be/6Fmtu-cPJMM). It sits above the event list on
// the Events tab. Nothing from YouTube loads until the member presses play, and the player uses
// the no-cookie address, so the page stays quiet until someone chooses to watch.
const VIDEO_ID = '6Fmtu-cPJMM';

const EventsVideoCard: React.FC = () => {
  const [playing, setPlaying] = useState(false);
  return (
    <section
      aria-label="Event highlights video"
      className="max-w-3xl mx-auto bg-white border border-zinc-200 rounded-3xl overflow-hidden shadow-sm md:flex"
    >
      <div className="md:w-1/2 relative aspect-video bg-black shrink-0">
        {playing ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${VIDEO_ID}?autoplay=1&rel=0&modestbranding=1`}
            title="Event highlights from across Los Angeles"
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
            className="absolute inset-0 w-full h-full border-0"
          />
        ) : (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            aria-label="Play the event highlights video"
            className="group absolute inset-0 w-full h-full"
          >
            <img
              src={`https://i.ytimg.com/vi/${VIDEO_ID}/hqdefault.jpg`}
              alt=""
              loading="lazy"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <span className="absolute inset-0 flex items-center justify-center bg-black/10 group-hover:bg-black/20 transition-colors">
              <span className="w-16 h-16 rounded-full bg-white/95 flex items-center justify-center shadow-lg group-hover:scale-105 transition-transform">
                <Play size={26} className="text-[#233DFF] ml-1" fill="#233DFF" />
              </span>
            </span>
          </button>
        )}
      </div>
      <div className="p-6 md:w-1/2 flex flex-col justify-center gap-2">
        <div className="pill pill-blue w-fit">Watch, 0:34</div>
        <h3 className="text-xl font-semibold tracking-tight text-zinc-900">Events happening across Los Angeles</h3>
        <p className="text-zinc-500 text-sm leading-relaxed">
          A quick look at the kinds of events you can find here. Search by zip code below, or switch to the map.
        </p>
      </div>
    </section>
  );
};

export default EventsVideoCard;
