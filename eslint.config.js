import tseslint from "typescript-eslint";
export default tseslint.config(
  { ignores: [".react-router/**", "build/**", ".local/**"] },
  ...tseslint.configs.recommended,
);
