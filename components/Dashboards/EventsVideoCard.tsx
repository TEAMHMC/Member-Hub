import React, { useState } from 'react';
import { Play } from 'lucide-react';

// The Event Finder video (34 seconds, youtu.be/6Fmtu-cPJMM). It sits above the event list on
// the Events tab, at the top of the list inside the panel, so it never changes the height of
// the panel itself. Nothing from YouTube loads until the member presses play, and the player uses
// the no-cookie address, so the page stays quiet until someone chooses to watch.
const VIDEO_ID = '6Fmtu-cPJMM';

const EventsVideoCard: React.FC = () => {
  const [playing, setPlaying] = useState(false);
  return (
    <section
      aria-label="Event highlights video"
      className="mb-6 bg-white border border-zinc-200 rounded-2xl overflow-hidden shadow-sm sm:flex"
    >
      <div className="sm:w-64 relative aspect-video bg-black shrink-0">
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
              <span className="w-14 h-14 rounded-full bg-white/95 flex items-center justify-center shadow-lg group-hover:scale-105 transition-transform">
                <Play size={22} className="text-[#233DFF] ml-1" fill="#233DFF" />
              </span>
            </span>
          </button>
        )}
      </div>
      <div className="p-4 sm:p-5 flex flex-col justify-center gap-1.5">
        <div className="pill pill-blue w-fit">Watch, 0:34</div>
        <h3 className="text-lg font-semibold tracking-tight text-zinc-900">Events happening across Los Angeles</h3>
        <p className="text-zinc-500 text-sm leading-relaxed">
          A quick look at the kinds of events you can find here. Scroll for what is coming up near you.
        </p>
      </div>
    </section>
  );
};

export default EventsVideoCard;
