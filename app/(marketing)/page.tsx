"use client";

import Link from "next/link";
import Image from "next/image";

import {
  FiArrowUpRight,
  FiStar,
  FiZap,
  FiPlus,
  FiTrendingUp,
} from "react-icons/fi";
import { AiFillMessage } from "react-icons/ai";

export default function Home() {
  return (
    <div className="min-h-screen overflow-x-hidden font-sans">
      {/* Main Content Grid */}
      <main className="grid w-full grid-cols-1 gap-0 lg:grid-cols-12">
        {/* Left Column - About Section */}
        <div className="bg-red-100 lg:col-span-3">
          <section className="flex min-h-0 flex-col justify-between gap-10 px-5 py-28 sm:px-8 sm:py-32 lg:min-h-[60vh] lg:px-8 lg:py-24">
            <div className="space-y-6">
              <p className="text-base md:text-lg leading-relaxed text-foreground">
                Tesla Medical Company is a provider of high-quality biomedical
                devices, offering advanced medical technology for hospitals and
                clinics. The company supplies diagnostic, monitoring,
                laboratory, and therapeutic equipment that meets international
                standards, supported by reliable technical service and
                professional customer care to enhance healthcare efficiency and
                patient outcomes.
              </p>
            </div>

            <Link
              href="#learn-more"
              className="inline-flex items-center gap-2 text-sm font-medium text-foreground underline underline-offset-4 hover:opacity-70 transition-opacity mt-auto"
            >
              LEARN MORE
              <FiArrowUpRight className="w-4 h-4" />
            </Link>
          </section>
        </div>

        {/* Center Column - Hero and Review */}
        <div className="lg:col-span-6 bg-gradient-to-br from-red-100 via-white to-red-100">
          {/* Hero Section */}
          <section className="flex min-h-[420px] items-center justify-center px-5 py-16 sm:min-h-[520px] sm:px-8 sm:py-20 lg:min-h-[60vh] lg:px-6 lg:py-16">
            <div className="max-w-3xl text-center !font-heading">
              <h1 className="text-4xl font-bold leading-[1.05] tracking-tight text-foreground sm:text-6xl lg:text-7xl xl:text-8xl">
                Advancing
                <br />
                YOUR
                <br />
                <span className="text-pink-400">Healthcare</span>
              </h1>
            </div>
          </section>

          {/* Review Section */}
          <div className="relative px-4 pb-8">
            <div className="p-8 shadow-lg max-w-md mx-auto bg-stone-200/80 backdrop-blur-xl">
              <div className="flex items-center gap-4 mb-6 ">
                <div className="relative rounded-full overflow-hidden bg-muted">
                  <Image
                    src="/assets/professional-therapist-woman-with-glasses-removebg-preview.png"
                    alt="Reviewer"
                    width={50}
                    height={50}
                    priority
                    className="object-cover"
                  />
                </div>
                <span className="text-sm font-medium text-foreground">
                  # REVIEW
                </span>
              </div>

              <h3 className="text-3xl font-bold text-foreground mb-4">
                I forgot about burnout!
              </h3>

              <div className="flex items-center gap-1">
                <span className="text-lg font-semibold text-foreground mr-2">
                  5.0
                </span>
                {[...Array(5)].map((_, i) => (
                  <FiStar
                    key={i}
                    className="w-5 h-5 fill-yellow-400 text-yellow-400"
                  />
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Right Column - Contact and Stats */}
        <div className="bg-stone-300 lg:col-span-3">
          <section className="relative flex min-h-0 flex-col items-center justify-center px-5 py-12 sm:px-8 lg:min-h-[60vh] lg:px-6 lg:py-12">
            <div className="relative w-full max-w-md">
              <div className="relative z-10 aspect-[4/5] w-full overflow-hidden rounded-t-[2rem] sm:aspect-[4/3] lg:aspect-[4/5]">
                <Image
                  src="/assets/professional-therapist-woman-with-glasses-removebg-preview.png"
                  width={400}
                  height={300}
                  alt="Specialist"
                  sizes="(max-width: 640px) calc(100vw - 2.5rem), (max-width: 1024px) 28rem, 25vw"
                  className="h-full w-full object-contain object-center"
                />
              </div>
              <div className="absolute bottom-0 left-0 right-0 z-20 h-px bg-black" />
              <div className="absolute bottom-[-2rem] left-1/2 z-30 -translate-x-1/2 rounded-full bg-pink-500 p-5 shadow-xl sm:p-6">
                <AiFillMessage className="h-6 w-6 text-white" />
              </div>
            </div>

            <div className="relative mt-0 w-full max-w-md overflow-hidden rounded-b-[50%] border border-t-0 border-neutral-400 bg-stone-300 px-4 pb-12 pt-14 sm:pb-16 lg:pb-12">
              <p className="text-center text-lg text-neutral-900 sm:text-xl">
                Contact our
                <br />
                Specialists
              </p>
            </div>
          </section>
        </div>

        {/* Bottom Left - Pricing */}
        <div className="lg:col-span-3 bg-red-100 border border-neutral-400">
          <section className="flex min-h-[280px] flex-col justify-center px-5 py-10 sm:px-8 lg:min-h-[40vh] lg:px-10 lg:py-12">
            <h2 className="text-xl md:text-2xl font-bold text-foreground mb-8">
              Group employees
              <br />
              sessions
            </h2>

            <div className="space-y-4">
              <button className="mb-4 flex w-full max-w-xs -rotate-3 items-center justify-center gap-3 rounded-full bg-black p-2 text-white transition-colors hover:bg-black/90 sm:-rotate-6">
                <div className="p-2 rounded-full bg-purple-500">
                  <FiZap />
                </div>
                <span className="flex-1 text-left">ANNUALY</span>
                <span className="font-semibold mr-2">$560</span>
              </button>

              <button className="w-full flex items-center justify-center max-w-xs rounded-full border-2 border-foreground bg-transparent text-foreground p-2 gap-3">
                <div className="p-2 rounded-full bg-black flex items-center justify-center">
                  <FiPlus className="text-white" />
                </div>
                <span className="flex-1 text-left">OTHER SESSIONS</span>
              </button>
            </div>
          </section>
        </div>

        {/* Bottom Center - 3D Image */}
        <div className="bg-stone-300 lg:col-span-6">
          <Image
            src="/assets/heart-hero.webp"
            alt="3D Graphic"
            width={700}
            height={400}
            sizes="(max-width: 1024px) 100vw, 50vw"
            className="h-auto w-full object-cover"
          />
        </div>

        {/* Bottom Right - Stats */}
        <div className="lg:col-span-3 bg-stone-300 border border-neutral-400">
          <section className="min-h-[40vh] flex flex-col items-center justify-center p-8 lg:p-12">
            <div className="text-center space-y-4">
              <h2 className="text-7xl md:text-8xl font-bold text-foreground">
                10K
              </h2>
              <p className="text-sm font-medium text-foreground">
                # TRUSTED BY USERS
              </p>

              <div className="inline-flex items-center gap-2 bg-white rounded-full px-4 py-2 shadow-md">
                <FiTrendingUp className="w-5 h-5 text-foreground" />
                <span className="text-lg font-semibold text-foreground">
                  +90%
                </span>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
