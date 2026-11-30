module.exports = {
  /*
    // To my future self:
    //  create a .env file with the following variables
    //  see .env.example

    env: {
        SCHEME: "http",
        HOST: "localhost:3000",

        MONGODB_URI: "mongodb://localhost:27017/levecms",

        // sha256 hash of password
        // this is "root"
        PASSWORD_HASH: "4813494d137e1631bba301d5acab6e7bb7aa74ce1185d456565ef51d737677b2",

        // JWT token secret
        JWT_SECRET: "MY_JWT_SECRET",

        // google analytics track code
        GA_TRACK_CODE: "G-QDSBDZSG0Z",
    },
    */

  swcMinify: true,
  output: "standalone",

  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
        ],
      },
    ];
  },

  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        os: false,
        path: false,
        https: false,
        http: false,
        net: false,
        tls: false,
      };
    }
    return config;
  },

  // productionBrowserSourceMaps: true,
};
