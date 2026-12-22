module.exports = {
  content: [
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: "#2B72FFE5",
        "primary-light": "#2B72FF14",
        "primary-lighter": "#2B72FF0F",
        success: "#1EEC7D",
        dark: "#1F1F1F",
        gray: {
          DEFAULT: "#999999",
          light: "#CFCFCF",
          lighter: "#EFEFEF",
          extra: "#F3F3F3",
          ultra: "#F5F5F5",
          pale: "#F8F9FC",
          subtle: "#F9F9F9",
          faint: "#FDFDFD",
        },
        danger: "#EB6161",
        warning: "#FF8510",
      },
    },
  },
};
