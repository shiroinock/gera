{
  description = "gera: UI の文言を、使われている画面を見ながら校正するアプリ";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs =
    { self, nixpkgs }:
    let
      systems = [
        "aarch64-darwin"
        "x86_64-linux"
        "aarch64-linux"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      packages = forAllSystems (pkgs: {
        default = pkgs.buildNpmPackage {
          pname = "gera";
          version = "0.1.0";
          src = pkgs.lib.fileset.toSource {
            root = ./.;
            fileset = pkgs.lib.fileset.gitTracked ./.;
          };
          nodejs = pkgs.nodejs_24;
          npmDepsHash = "sha256-XyRrlHWSGnAJtug88YU9bNd4/SgSZv4FkGw4UrWW8bk=";
          doCheck = true;
          checkPhase = ''
            runHook preCheck
            npm run check
            runHook postCheck
          '';
          nativeBuildInputs = [ pkgs.makeWrapper ];
          installPhase = ''
            runHook preInstall
            mkdir -p $out/lib/gera $out/bin
            cp -r dist $out/lib/gera/
            cp -r examples $out/lib/gera/
            # レンダラーの多くは node で立てるので、PATH に入れておく
            makeWrapper ${pkgs.lib.getExe pkgs.nodejs_24} $out/bin/gera \
              --add-flags $out/lib/gera/dist/gera.js \
              --prefix PATH : ${pkgs.lib.makeBinPath [ pkgs.nodejs_24 ]}
            runHook postInstall
          '';
          meta.mainProgram = "gera";
        };
      });

      apps = forAllSystems (pkgs: {
        default = {
          type = "app";
          program = pkgs.lib.getExe self.packages.${pkgs.stdenv.hostPlatform.system}.default;
          meta.description = "UI の文言を、使われている画面を見ながら校正する";
        };
      });

      checks = forAllSystems (pkgs: {
        default = self.packages.${pkgs.stdenv.hostPlatform.system}.default;
      });

      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShellNoCC { packages = [ pkgs.nodejs_24 ]; };
      });

      formatter = forAllSystems (pkgs: pkgs.nixfmt);
    };
}
