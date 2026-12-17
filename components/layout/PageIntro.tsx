type PageIntroProps = {
  backdrop: string;
  title: string;
  description: string;
};

export function PageIntro({ backdrop, title, description }: PageIntroProps) {
  return (
    <section className="page-intro px-5 sm:px-8">
      <div className="page-intro-word" aria-hidden="true">{backdrop}</div>
      <div className="relative mx-auto max-w-7xl">
        <div aria-hidden="true" className="mb-5 h-1 w-10 bg-volt" />
        <h1 className="max-w-4xl font-display text-4xl font-black leading-[1.05] text-white sm:text-6xl lg:text-7xl">{title}</h1>
        <p className="mt-5 max-w-xl text-base leading-7 text-steel sm:text-lg">{description}</p>
      </div>
    </section>
  );
}
