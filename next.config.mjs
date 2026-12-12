/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: false,
  outputFileTracingIncludes: { "/*": ["./sql/016_valorant_teams.sql", "./sql/017_valorant_pre_show_checkin.sql", "./sql/018_tournament_admin.sql"] },
  async headers() {
    return ["/brackets/:path*", "/api/brackets/:path*", "/obs/:path*", "/match-veto", "/match-room", "/api/match-veto"].map((source) => ({ source, headers: [
      { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }, { key: "Referrer-Policy", value: "no-referrer" },
    ] }));
  },
};

export default nextConfig;
