# Changelog

All notable changes to this project will be documented in this file.
Commits follow the [Conventional Commits](https://www.conventionalcommits.org/) spec.

## [5.4.0](https://github.com/raslan/parallax/compare/v5.3.0...v5.4.0) (2027-01-01)


### Features

* **subtitles:** pick the language when generating from audio ([f2e026d](https://github.com/raslan/parallax/commit/f2e026d87488ee2e5017ba81aec18788b378587d))


### Bug Fixes

* **libraries:** keep a file change during startup from hanging the app ([c0c64e2](https://github.com/raslan/parallax/commit/c0c64e2cb9ea60accb91372fdbd51c46dfee55a9))
* **libraries:** keep live updates when one type leaves a shared folder ([187d0e5](https://github.com/raslan/parallax/commit/187d0e5ca93ad505c3681e80076c0f91a86a05be))

## [5.3.0](https://github.com/raslan/parallax/compare/v5.2.0...v5.3.0) (2026-12-31)


### Features

* **api:** list every folder below a path ([5aa0869](https://github.com/raslan/parallax/commit/5aa0869606f0f523d6ff72909868a687671ad106))
* **audio-compress:** action row, options drawer and state on the files ([6a625a8](https://github.com/raslan/parallax/commit/6a625a843ce253a4466fdd9bc4ef467217615623))
* **audio-compress:** select all files not in the target codec ([2c26d7c](https://github.com/raslan/parallax/commit/2c26d7c615b87338d7f6ec0d9152f961f5c208c3))
* **audio-duplicates:** move criteria to Options and actions to the row ([e63dc00](https://github.com/raslan/parallax/commit/e63dc00ac1bb54c35b72bd87fab590232a9d9ea8))
* **audio-toolbox:** action row, select mode and fixes in a drawer ([ee787f0](https://github.com/raslan/parallax/commit/ee787f0e7bd6d0f5922225685a493e3c000c8a97))
* **browse:** fold long folder lists in list view ([356a409](https://github.com/raslan/parallax/commit/356a4092a886c3d8039fa150b158c1beeb7584b4))
* **browse:** keep your folder, filters and sort between pages ([358f23d](https://github.com/raslan/parallax/commit/358f23dfe6b778389ffbe43ef46c09a6e194da09))
* **browse:** put View & Filter first on every page ([3378324](https://github.com/raslan/parallax/commit/3378324662f424a62348bff5e3723871e96ce828))
* **browse:** show active filters and folder covers ([7f2ab40](https://github.com/raslan/parallax/commit/7f2ab401d6ce92812d1dfd22512a5f2e5e4d6b56))
* **compress:** action row, select mode and a settings drawer ([a68e619](https://github.com/raslan/parallax/commit/a68e6198d7b9937d7d54a4790fe74768518beb5a))
* **compress:** bring back None and underline the selection links ([6b02fbb](https://github.com/raslan/parallax/commit/6b02fbb09deda40b136facf0cf5a0f20cdfa5bd8))
* **compress:** bring the phone's selection row in line ([db924ec](https://github.com/raslan/parallax/commit/db924ece7304cc1a6f2a39480fd169dd588d213d))
* **compress:** copy the video and change only the audio ([eda1301](https://github.com/raslan/parallax/commit/eda13018f8727feb48d142a3bcf3aaa989f6c46e))
* **compress:** give selecting a row of its own ([6dab7ce](https://github.com/raslan/parallax/commit/6dab7ceb440f204bfd8f495b75464be703d70421))
* **compress:** one row for finding, picking and compressing ([b62d899](https://github.com/raslan/parallax/commit/b62d899276831bc77fe5d762ec0c80bdd6cbafe7))
* **compress:** shorten the selection row with icons and Skip ([1d77056](https://github.com/raslan/parallax/commit/1d77056de2357ea3cca9a7fc777a34d2cc2c10a6))
* **compress:** show progress, results and undo on each file ([588d03a](https://github.com/raslan/parallax/commit/588d03ae08d29a1bed38eefd8c7b6376fdfe8d80))
* **duplicates:** keep the Observatory favorite among equal copies ([4aeb81a](https://github.com/raslan/parallax/commit/4aeb81ad1c53f663cbd52b1192b985c85fcd7bbe))
* **duplicates:** move criteria to Options and actions to the row ([d24f38c](https://github.com/raslan/parallax/commit/d24f38c83f3b3e2623e1923b474e9b434cf63026))
* **files:** action row and select mode ([ac49040](https://github.com/raslan/parallax/commit/ac49040d626391bb1379709cdaee59e10f54850e))
* **files:** close the shared parts' gaps for the other pages ([39e189c](https://github.com/raslan/parallax/commit/39e189c20745ef03ba651356596ac8158af62ee9))
* **files:** let a page turn its videos' pictures ([4982dab](https://github.com/raslan/parallax/commit/4982dab5a135cdd94482249b95862427fa75709e))
* **files:** pick a merge destination from a searchable tree ([f77b2df](https://github.com/raslan/parallax/commit/f77b2df4147e538c11670cd38ff51623052856d9))
* **image-compress:** action row, options drawer and state on the files ([736a60d](https://github.com/raslan/parallax/commit/736a60d5d47dd00ac3937eb24903bb8c03ebb762))
* **jobs:** refuse a file that is already in a job ([fb4b802](https://github.com/raslan/parallax/commit/fb4b802f07e6a2271242c07867c4a0d89a95fbb5))
* **jobs:** report progress and results for each file ([123a13a](https://github.com/raslan/parallax/commit/123a13aabee92c3f1ede9e8072d589553acc3026))
* **jobs:** say how many files failed when a job finishes ([3795743](https://github.com/raslan/parallax/commit/3795743831c85c8911650d1c6bfd776425443577))
* **jobs:** say what is running in the header ([a30b9a9](https://github.com/raslan/parallax/commit/a30b9a96f686dcb9fca784c5446b5b570ad159dc))
* **library:** choose 4:3 or 16:9 pictures in View & Filter ([c24e3fb](https://github.com/raslan/parallax/commit/c24e3fb4bdae4f9a7b8287c6de0f95c1d7111af9))
* **nav:** collapse the desktop sidebar to icons ([4119e88](https://github.com/raslan/parallax/commit/4119e883f80ea25b7f6cc91990097879cd0e2850))
* **observatory:** keep the name box beside View & Filter ([332915f](https://github.com/raslan/parallax/commit/332915fed64763d34abca2c163c5476b225798a2))
* **observatory:** put View & Filter first, as in Parallax ([f62708d](https://github.com/raslan/parallax/commit/f62708daccbced2b080d68e299f7884abb6f6bd9))
* **organize:** move files with the searchable folder tree ([87b8ed0](https://github.com/raslan/parallax/commit/87b8ed0262056b06cc0a475b058935819fd04ea8))
* **splice:** add Invert and Smart, keep the draft across pages ([f7f1602](https://github.com/raslan/parallax/commit/f7f16020644a7d6602c07768b7e0223e1cf7be5d))
* **splice:** merge in three steps ([9d7d5ef](https://github.com/raslan/parallax/commit/9d7d5eff7fa854752277e8adb98f4c157e09f2c1))
* **toolbox:** action row, select mode and fixes in a drawer ([0dd2244](https://github.com/raslan/parallax/commit/0dd22447f82293a81e5099af5f1b441e7823cbd8))
* **toolbox:** group the fixes to add and preview the rotation ([a25cefe](https://github.com/raslan/parallax/commit/a25cefe49e6070ccab521dd800fe0aee1f3b8cd4))
* **tools:** repair damaged audio in compress and toolbox ([aa7d7ea](https://github.com/raslan/parallax/commit/aa7d7ea3e76054950c0304c545a17e9ff3f2769c))
* **ui:** add a searchable folder tree ([c73d7ae](https://github.com/raslan/parallax/commit/c73d7aec11defb0f5588c33641cc3f838e5e6208))
* **ui:** clearer file progress, step trail and a sidebar that opens ([7ecbf8e](https://github.com/raslan/parallax/commit/7ecbf8e8f19bf5d7bd789e3afb086ed88ea13d69))
* **ui:** put the sidebar's button in its own top row ([d5b1d92](https://github.com/raslan/parallax/commit/d5b1d92a8d7598f26bd47928f462fe06b417c7c3))
* **ui:** use the folder tree for every folder choice ([cb810d3](https://github.com/raslan/parallax/commit/cb810d3abcfdaad9a2b059c1edc77681a7f905f0))
* **upscale:** action row, options drawer and state on the files ([f44e275](https://github.com/raslan/parallax/commit/f44e275a92a575f88320c42d3bf7c9ddf3119460))
* **viewer:** show every detail of a file ([3ad8010](https://github.com/raslan/parallax/commit/3ad80108087ab66e8a0261fd1921162a92962f62))


### Bug Fixes

* **api:** answer 404 for an id too large to exist ([2d69bb0](https://github.com/raslan/parallax/commit/2d69bb0dc4f7754dfa65239fa66c7f2d5bc59800))
* **audio-toolbox:** record whether the original is kept, for Undo ([8dae278](https://github.com/raslan/parallax/commit/8dae27856ae1e31a0ef1eb0df4aeb379c5ceeab2))
* **browse:** leave on-demand fields out of Smart select ([845337f](https://github.com/raslan/parallax/commit/845337f5a599ad32df3a5f83ec8ce256f45b7e7e))
* **compress:** keep the action row inside narrow windows ([fd3e10d](https://github.com/raslan/parallax/commit/fd3e10d964b77570362637d9e966880e779e052a))
* **compress:** offer Skip when every pick has the codec already ([4f73ad4](https://github.com/raslan/parallax/commit/4f73ad4518f431d034f53e46f7cff0a8af2a662e))
* **duplicates:** keep a held copy unticked after None or a delete ([bc03d4e](https://github.com/raslan/parallax/commit/bc03d4ead6ef34c7395a2cdb8a6f409c4d695d0a))
* **duplicates:** tick and delete only by the criteria shown ([1c02d45](https://github.com/raslan/parallax/commit/1c02d45d8cd2dab554df871bf7ab4c50ec83c19d))
* **files:** keep an audio list's columns in line beside a result ([51507a5](https://github.com/raslan/parallax/commit/51507a57827000c59d4f99f4169f5b75e51d0b8c))
* **files:** keep the page still for a lasting selection row, name merges ([02296c7](https://github.com/raslan/parallax/commit/02296c76e719586e1ef5141df666177e411d4235))
* **files:** offer no Undo for a copy beside its original ([ddd88d9](https://github.com/raslan/parallax/commit/ddd88d920fb25f5d664d37907996b7105c05e903))
* **identify:** keep backups on a renamed folder ([794f8ea](https://github.com/raslan/parallax/commit/794f8ea92615c40ec85f80fa7e6e8374ab4003b8))
* **identify:** never rename one file over another ([11cd7ad](https://github.com/raslan/parallax/commit/11cd7adbb788f68d6d2769549bfbc606756ddd1e))
* **identify:** refuse to rename any library's own folder ([96c0bd8](https://github.com/raslan/parallax/commit/96c0bd88e1053adace59cc9b9772a65785b97747))
* **identify:** spare a link's file and number same-language subtitles ([777ab17](https://github.com/raslan/parallax/commit/777ab17043decf6d257b57e58c694bf80fd33c00))
* **image-compress:** keep the Live Photo dialog true to the selection ([b1c9b56](https://github.com/raslan/parallax/commit/b1c9b56b5d14d9119131bd7b7901f175837a7927))
* **images:** never move Live Photo clips without saying so ([8b3edd8](https://github.com/raslan/parallax/commit/8b3edd85539f04cba19bf5fe7205cf24d82e7abf))
* **jobs:** free each file as soon as its job is done with it ([879d778](https://github.com/raslan/parallax/commit/879d778f7d093f07420e454b6af8ad2e9cd5b833))
* **library:** show the tick on a picked card in the black theme ([c772994](https://github.com/raslan/parallax/commit/c772994ccee816080b7f00e879f5e490e9a4bf1a))
* **organize:** change and clear tags a MOV or 3GP already has ([74bf3b7](https://github.com/raslan/parallax/commit/74bf3b7259228d19a6fc892c14be4a087f7ad7a9))
* **organize:** never show the last root's folders when moving files ([8306d5d](https://github.com/raslan/parallax/commit/8306d5d9e31ac76d1a45039c375c0ece796c2f81))
* **originals:** keep a file whose old backup is gone from disk ([23a6666](https://github.com/raslan/parallax/commit/23a666619ef79a68bb526f4a650f633060a18daa))
* **originals:** refuse to restore a file that is in a job ([b9b03ef](https://github.com/raslan/parallax/commit/b9b03effcf9b61915579473568db9b4656a20315))
* **splice:** keep a stored draft from losing or mixing up files ([d68d81a](https://github.com/raslan/parallax/commit/d68d81af4bb2ef1efd1dceff81a261d6522e0bc5))
* **toolbox:** never replace a file with a cut-off or outdated one ([191ba61](https://github.com/raslan/parallax/commit/191ba617cd699c14cb03405d942576b2521477d4))
* **toolbox:** say on a tap why Fix is off, and make trims readable ([9b6d032](https://github.com/raslan/parallax/commit/9b6d032649b10a28fea969a81af7c6765e4ac2b9))
* **ui:** bring back the tooltip on a setting's remove button ([4ce32f8](https://github.com/raslan/parallax/commit/4ce32f8f0e1945963910d6864f260c8e037d48a8))
* **ui:** keep folder choices exact with odd names, links and rescans ([f83b5c3](https://github.com/raslan/parallax/commit/f83b5c3678f8de7f2a6a32037c65d1545d2ec498))
* **ui:** open Merge at its folder and always show why one is locked ([862aac8](https://github.com/raslan/parallax/commit/862aac89a7777120dac250cda73553e52591184f))
* **ui:** return to the chosen folder and tell screen readers its place ([d8cc959](https://github.com/raslan/parallax/commit/d8cc959fd3a78fce19a957dcc69f3064d5a8dc89))
* **ui:** show a not found page for unknown addresses ([91ba08b](https://github.com/raslan/parallax/commit/91ba08bd6b00503ca15ed26c30ce4c13407de221))
* **upscale:** stop saying the original is never touched ([5850b16](https://github.com/raslan/parallax/commit/5850b16341022c5c8c0ec4f4c5818618341de426))
* **viewer:** fit file details beside every picture and restore scroll ([90f9e92](https://github.com/raslan/parallax/commit/90f9e92457219c539a9c90d226cc562473d670a1))


### Refactor

* **browse:** drop the page settings slot nothing uses ([6972fd7](https://github.com/raslan/parallax/commit/6972fd730193db5857e76f3c4aeb4ef79e3aeb7f))
* **ui:** remove the old settings bar ([1e650b5](https://github.com/raslan/parallax/commit/1e650b50ceaf74386f3eaadfff0a48ef239022fc))

## [5.2.0](https://github.com/raslan/parallax/compare/v5.1.0...v5.2.0) (2026-12-26)


### Features

* **browse:** filter images by format ([0629bd8](https://github.com/raslan/parallax/commit/0629bd810924d98ff8f2d178fdd1c9d568deff03))
* **browse:** filter videos and audio by codec ([5718223](https://github.com/raslan/parallax/commit/5718223d0a41ff55855f82a2375389343515b830))
* **browse:** offer the same filters and sorts on every file page ([81b19d8](https://github.com/raslan/parallax/commit/81b19d850149d0b08222258bc97bba23ecaf47e4))
* **compress:** add combine audio tracks ([d98233a](https://github.com/raslan/parallax/commit/d98233a7aefb55b55ba61cd21a9f318c31fb4f4a))
* **libraries:** filter files by observatory favorite ([3eb7479](https://github.com/raslan/parallax/commit/3eb74793f9b3ccbc1d7203237051ac141254939d))
* **libraries:** mark observatory favorites in file lists ([f808cb7](https://github.com/raslan/parallax/commit/f808cb7db28657cf412e03089b2ddb5b6ac350e6))
* **libraries:** merge one library folder into another ([8421883](https://github.com/raslan/parallax/commit/84218834dd7af5253fe6349be2e0680b5972be85))
* **libraries:** plan a folder merge ([8e61320](https://github.com/raslan/parallax/commit/8e61320fc56e9d9f486538dee6549ecde9fd8623))
* **libraries:** rename a folder inside a library ([57e01de](https://github.com/raslan/parallax/commit/57e01de606ee3ba13003a18319cb9abda5a3fc0c))
* **libraries:** rename and merge buttons on folder cards ([44f4aed](https://github.com/raslan/parallax/commit/44f4aedb4122ea0852615c39a2524ce5e1d23625))
* **libraries:** rewrite stored paths when a folder moves ([81baca6](https://github.com/raslan/parallax/commit/81baca66473192fb8d3fcd806f44ff40b335ac3e))
* **libraries:** warn before deleting observatory favorites ([a1b054a](https://github.com/raslan/parallax/commit/a1b054a8c866edb0b17124939a780a6c3ec66d73))
* **observatory:** find favorites again after outside renames ([fe49011](https://github.com/raslan/parallax/commit/fe49011237bfc77a68f533baababad00fbb245ba))
* **observatory:** move favorites, names and covers with a folder ([a97da5b](https://github.com/raslan/parallax/commit/a97da5b27e993c56a0872eb2e14e291934e6a2fe))
* **observatory:** option to sort favorites first ([6f39fe0](https://github.com/raslan/parallax/commit/6f39fe08509697f8ba8f032115b9ed8fa7500be9))
* **observatory:** record a fingerprint for each favorite ([8387d30](https://github.com/raslan/parallax/commit/8387d30396e0070770929d914ba7efa3d3118410))
* **organize:** add a name box and the View & Filter sheet ([f430616](https://github.com/raslan/parallax/commit/f430616b4d2cbd49ebae6fc9553b96d657c1ef30))
* **settings:** confirm nvidia install when no card is found ([35d5d75](https://github.com/raslan/parallax/commit/35d5d758bdf0baedfa2b0a035ed1aadd01b9e162))
* **splice:** choose the audio track of each file ([6ff1e73](https://github.com/raslan/parallax/commit/6ff1e738bc54aad0e54c148c56e965dba846d1bb))
* **splice:** join subtitles into the merged video ([c09cf2a](https://github.com/raslan/parallax/commit/c09cf2af1ddaf608da66f9edb8d8157538542019))
* **tools:** add Audio Controls browsing routes ([9d5902e](https://github.com/raslan/parallax/commit/9d5902e105821e01a0a1cfb21a1ca80a173cafc7))
* **tools:** add the Audio Controls page ([48796b7](https://github.com/raslan/parallax/commit/48796b70c5185ea361da5faf01c143808f9289ee))
* **tools:** add the audio track engine ([af8408e](https://github.com/raslan/parallax/commit/af8408edc8173bef025946ef4ee3fd6e3ddc9c65))
* **tools:** change default and remove audio tracks in bulk ([ff27b77](https://github.com/raslan/parallax/commit/ff27b771cee0e49a3b9dc8251566c566f27f9a4e))
* **tools:** combine audio tracks into one ([58bf800](https://github.com/raslan/parallax/commit/58bf8000e9361a669779f6919ac49fee0b2b2175))
* **tools:** detect the language of audio tracks ([e1f2f41](https://github.com/raslan/parallax/commit/e1f2f418e1e2751a6b52b8ce5cb0bd7b531cc108))
* **tools:** sample and tag audio tracks ([bb48951](https://github.com/raslan/parallax/commit/bb4895169fd2434d74be03b8f5d723e2ab09ac56))


### Bug Fixes

* **browse:** speed up language filters and find MPO photos ([bdc0572](https://github.com/raslan/parallax/commit/bdc0572754badb8d3ac4aed9566ffbbe3208b401))
* **compress:** fail fast on unwritable folders and report failures ([38a05d4](https://github.com/raslan/parallax/commit/38a05d46fbf28e90e869e08b9b021857b031c25f))
* **compress:** keep sync and retries when combining audio ([e170fdb](https://github.com/raslan/parallax/commit/e170fdb7cf2a53bd01565d22363c7a69c2ab97c7))
* **downloads:** put a channel's videos in one folder named after it ([0faacbc](https://github.com/raslan/parallax/commit/0faacbc7a7264a5e1464f25dceffc6d76dfd6026))
* **downloads:** say when a channel has nothing new ([d02ecdb](https://github.com/raslan/parallax/commit/d02ecdbea9b37190bf5b6990df5fbdaadb4f83a2))
* **downloads:** skip files a channel already has when pasted again ([9598ffd](https://github.com/raslan/parallax/commit/9598ffd545bd329c02d0471aba469f826dc7e25f))
* **downloads:** tell a channel's videos apart by link, not title ([43893a5](https://github.com/raslan/parallax/commit/43893a57c092cad6233e869297b43899a86a4392))
* **files:** keep file names readable in the list on narrow windows ([bf5258b](https://github.com/raslan/parallax/commit/bf5258b39111e9382ae4af1ea126692d50aa92b4))
* **identify:** refuse to rename media roots and app folders ([d15caf1](https://github.com/raslan/parallax/commit/d15caf1a46382bb92a1eb46b59bef9b9a7ecb983))
* **libraries:** harden the folder rename and merge dialogs ([a37ebe4](https://github.com/raslan/parallax/commit/a37ebe44acd76b18fbc9373d91f65636d038fbd5))
* **libraries:** keep a merge safe through scans, cancel and power loss ([3f6cc48](https://github.com/raslan/parallax/commit/3f6cc486672cbf6cf49de5b60ce9453b163a3929))
* **libraries:** keep live records when stored paths are rewritten ([0e02529](https://github.com/raslan/parallax/commit/0e025297fee621ab279ff36dd07ae788941f7452))
* **libraries:** keep merged names apart on case-insensitive mounts ([0845c68](https://github.com/raslan/parallax/commit/0845c680dafdb9fb21bc5ef6185e61e92fee15d3))
* **libraries:** keep records and favorites through an interrupted rename ([548bbae](https://github.com/raslan/parallax/commit/548bbae20274e4d8eeab20c791cf3253d153e04d))
* **libraries:** keep shows, downloads and stars safe in folder changes ([ecbf6ad](https://github.com/raslan/parallax/commit/ecbf6ad1378e93d96032ade287c4b4c904d3608e))
* **libraries:** never delete a source that changed while it was copied ([b41e5ad](https://github.com/raslan/parallax/commit/b41e5ad58b2efae7dce37621c0c6b7c32a9b40df))
* **libraries:** never delete on a stale favorite answer ([4c28e7c](https://github.com/raslan/parallax/commit/4c28e7cfd4edf456d8a2d56e4a743772a5315c30))
* **libraries:** never drop a moved favorite in recovery ([887dab0](https://github.com/raslan/parallax/commit/887dab071f55a8b543d98d6d19dab4f41afec2a6))
* **libraries:** never leave a rename stuck unfinished ([6fe1a58](https://github.com/raslan/parallax/commit/6fe1a58246f7ee3d754309326a2eeb96fd51b07b))
* **libraries:** never treat unknown favorites as unstarred ([1f3d1e4](https://github.com/raslan/parallax/commit/1f3d1e4f5e25a48009e5aa1be364a489d1825b5d))
* **libraries:** show an error when the library list cannot be read ([045f50d](https://github.com/raslan/parallax/commit/045f50d828a5445f402adf9a1eef61b4eee7681d))
* **observatory:** a deleted favorite never passes its star on ([6af19c0](https://github.com/raslan/parallax/commit/6af19c07b15ad6dd6aed78b7b5fc9290cf994f4d))
* **observatory:** follow stars through reorders and library moves ([d997d9f](https://github.com/raslan/parallax/commit/d997d9ffc2cceb8facfbc7380eb8eae5cbd00d45))
* **observatory:** keep favorites when parallax renames files ([5c1ced3](https://github.com/raslan/parallax/commit/5c1ced3c9fb5c526ce036b8c559d1d7c7a742022))
* **observatory:** keep your place when starring in the viewer ([621e083](https://github.com/raslan/parallax/commit/621e083a1349ecdd2b06a11c7922b1ab3db45ee3))
* **observatory:** let a renamed folder keep its own name and cover ([136abed](https://github.com/raslan/parallax/commit/136abedaef1aa69006fcec6d0002b3bfbba01828))
* **observatory:** only relink a favorite that is really gone ([152d8d4](https://github.com/raslan/parallax/commit/152d8d4661157dd2ef288ecc5a8cace951f11a0a))
* **observatory:** retry held favorite relinks and tell open pages ([2c30ae2](https://github.com/raslan/parallax/commit/2c30ae244b682795cd50e36e6083d17da98ca693))
* **organize:** say folder rename does not keep library data ([721d213](https://github.com/raslan/parallax/commit/721d213dfaf2ec443af00ba5786b4d3eb7c0c244))
* **organize:** say when favorites are found again after a rename ([492eecf](https://github.com/raslan/parallax/commit/492eecf7724e0dfde01afaa6ffe0746ea5b6766c))
* **site:** correct comment contrast and clip video role ([44250cf](https://github.com/raslan/parallax/commit/44250cfe7e2640bef9f1f961008c07122b1a37aa))
* **splice:** skip unstated stream lengths ([1a37206](https://github.com/raslan/parallax/commit/1a37206d6c4f81ef654496d92f60572fc974b799))
* **subtitles:** keep the page drawn while favorite marks reload ([8f36579](https://github.com/raslan/parallax/commit/8f3657941dd5e62cdf36fff4bd685969d55f7005))
* **tools:** check the whole track before calling it silent ([76064fa](https://github.com/raslan/parallax/commit/76064fa5e9e8d6171bacc7103184d20a5665d945))
* **tools:** correct the audio and splice problems found in review ([3502ecd](https://github.com/raslan/parallax/commit/3502ecd04eeee1e466aac39cf086c2ca4e031b3f))
* **tools:** keep a language picked while detection runs ([063972c](https://github.com/raslan/parallax/commit/063972cd82eef38db3adf0bd60a6368eba39ef27))
* **tools:** keep edits valid when a tag changes under a rule ([6e25f19](https://github.com/raslan/parallax/commit/6e25f19b07d27db50a1981ca957a754f61fd59fc))
* **tools:** keep every channel and level when combining tracks ([53ce4dd](https://github.com/raslan/parallax/commit/53ce4dd463682f7c7af2e2c96a2269efa6c550e9))
* **tools:** keep every speaker when combining unlike layouts ([57acb6b](https://github.com/raslan/parallax/commit/57acb6be51493cdbb011d124c070cc1bca5d6147))
* **tools:** keep every stream and tag when editing audio tracks ([120050e](https://github.com/raslan/parallax/commit/120050e2b7f6f294929200efd421572fd876b3f8))
* **tools:** keep MP4 metadata boxes when editing tracks ([4e4682e](https://github.com/raslan/parallax/commit/4e4682e05ac5244897a5690a8e2c16f14baf3a00))
* **tools:** limit sample runs and keep the all-files rule current ([0657ce4](https://github.com/raslan/parallax/commit/0657ce4cc3f4e13a07e6629af34b8b035a132906))
* **tools:** read each audio language as one code ([3614d5a](https://github.com/raslan/parallax/commit/3614d5a5ea6d224062025c3595ebd72a5ed11701))
* **tools:** refuse a track change when titles no longer match ([5415e75](https://github.com/raslan/parallax/commit/5415e754e8ca3e781b60815c3ebf9ae81a63d0be))
* **tools:** rescan when Organize or Audio Controls is opened ([a9695f1](https://github.com/raslan/parallax/commit/a9695f160a55b4550d94a2e4d0b3e36eefb86b7e))
* **tools:** show hidden videos, keep filters removable in Audio Controls ([4630714](https://github.com/raslan/parallax/commit/4630714cd1e25c9d35dd7e9975d3e7344718d2fe))
* **tools:** state default changes and skip files changed since opening ([95fad39](https://github.com/raslan/parallax/commit/95fad39dfc1adf8f1f896edc8a8404702352d76d))


### Performance

* **browse:** read stored tracks once when listing videos ([1bd9478](https://github.com/raslan/parallax/commit/1bd9478f106afa1b8139c637dbceaa32fe8aedd8))

## [5.1.0](https://github.com/raslan/parallax/compare/v5.0.0...v5.1.0) (2026-12-19)


### Features

* fix mouse and touch events overlaps for player ([c3fb321](https://github.com/raslan/parallax/commit/c3fb32125d63b570dd6d81b76864c158f5abab9e))
* **splice:** accept an output folder for a merge ([aacdc3d](https://github.com/raslan/parallax/commit/aacdc3d1735e37817198403641e6ae122cdce625))
* **splice:** choose where the merged file is saved ([b0727e2](https://github.com/raslan/parallax/commit/b0727e251089300c67bae8850540e1dd95897410))


### Bug Fixes

* **splice:** check folders off the event loop, hide skipped ones ([fc9ece1](https://github.com/raslan/parallax/commit/fc9ece1bce6eb29bdded6feb5e7c2bc4d4aca35b))


### Refactor

* fix most lint suppressions and drop dead ones in site ([b275401](https://github.com/raslan/parallax/commit/b27540128ca6b9c5c7c1ea2865b071f218d9d019))

## [5.0.0](https://github.com/raslan/parallax/compare/v4.3.1...v5.0.0) (2026-12-17)


### ⚠ BREAKING CHANGES

* add Observatory to website and release v5

### Features

* add Observatory to website and release v5 ([b0a43d6](https://github.com/raslan/parallax/commit/b0a43d666437f470af13a12a0b96783499c3f83a))
* **audio:** put the audio pages on the browse shell ([698999f](https://github.com/raslan/parallax/commit/698999f452ab5fff85355ffe33390b3253ebc8d0))
* **auth:** sign every browser out when the server starts ([3a1b07f](https://github.com/raslan/parallax/commit/3a1b07ff51d7548037d15db6e0ea95c92c5d4d00))
* **compat:** carry 4.x backups and Observatory choices into v5 ([c960771](https://github.com/raslan/parallax/commit/c96077132214500ff920bc7d439099f8847cd716))
* **compress:** measure estimators and use them in the size estimate ([3da66e6](https://github.com/raslan/parallax/commit/3da66e63b026be9b7ed74eec6db27e32ad74d983))
* **downloads:** embed view count as a VIEW_COUNT tag ([c6b6b05](https://github.com/raslan/parallax/commit/c6b6b05c141ea283fb2e873dc0dcb0c13735ce83))
* **downloads:** keep VIEW_COUNT in mp4 files ([9d7c0b4](https://github.com/raslan/parallax/commit/9d7c0b453e6e1fd1bf8ee59921a96bd18b87f353))
* **downloads:** replace deno with a self-updating node runtime ([367168a](https://github.com/raslan/parallax/commit/367168ad8062c1bd932eecfde7cd08c1f1fece09))
* **downloads:** share one yt-dlp between downloads and galleries ([6992737](https://github.com/raslan/parallax/commit/699273724c611b4d9c481326306c09a79ecb399a))
* **downloads:** update tools only when newer and flag new versions ([9276f44](https://github.com/raslan/parallax/commit/9276f444ded1892010111594a324f0485207378e))
* **files:** the browse shell and View & Filter on Video Files ([f5abdaa](https://github.com/raslan/parallax/commit/f5abdaa59c3dde4098940b8cfa07b4483583e717))
* **images:** put the image pages on the browse shell ([b1b34bb](https://github.com/raslan/parallax/commit/b1b34bb02fa0c0093e2bbd2c07663713b5e2c07b))
* **libraries:** library folders and a shared catalogue read model ([a0c4cf8](https://github.com/raslan/parallax/commit/a0c4cf81dedc9f5634c9f1f058ced03835a99dad))
* **libraries:** manage folders in Settings, with what is computed ([e91338a](https://github.com/raslan/parallax/commit/e91338a89520fffe0256a32c331b9cbc5c93aaef))
* **libraries:** set how often every library is checked ([7f8d64a](https://github.com/raslan/parallax/commit/7f8d64a0b1149223ce2d65b5ce70f16fe8f731d3))
* **maintenance:** add a deprecations section to remove replaced files ([ebdcb77](https://github.com/raslan/parallax/commit/ebdcb77873cde512b80d041d6c8deb7ae06aaa47))
* **maintenance:** list and delete leftover downloads and orphan backups ([0e56b77](https://github.com/raslan/parallax/commit/0e56b7792a42fa5003c07ddf7da2ca86c3c8e7e2))
* **observatory:** pinch, wheel and drag zoom for video ([2752557](https://github.com/raslan/parallax/commit/2752557d9c0b3d3ae4c325d1303fdc32a3c6a473))
* **observatory:** run Observatory on the shared libraries ([2071704](https://github.com/raslan/parallax/commit/2071704a7eeee4be8a3d35c2095265f3f51f6b54))
* **originals:** one Originals system for video, audio and images ([8ba31ca](https://github.com/raslan/parallax/commit/8ba31cad00ad512aceb2419b3dfcc889b0259ca1))
* **player:** viewer modals get Observatory's keys and dialog focus ([e08d974](https://github.com/raslan/parallax/commit/e08d974f1b375e16b863e0bb0ee944f7588fb15e))
* **settings:** move settings sections into their own sidebar ([d38fea2](https://github.com/raslan/parallax/commit/d38fea201eba8041a4f08a79de53303fbe2d741f))
* **shows:** add a single video as a source ([d35f484](https://github.com/raslan/parallax/commit/d35f4849885e5b9824126cca71a37d83d1aabfeb))
* **shows:** add a single video as a source from the dialog ([c869c22](https://github.com/raslan/parallax/commit/c869c22d74ed99a83259966e086679305e233ebd))
* **shows:** add bulk forget, delete and download again routes ([07946d0](https://github.com/raslan/parallax/commit/07946d003f67830934cbe2ff56b8d384255429db))
* **shows:** add Custom Shows page, sidebar headings and show creation ([f0922b8](https://github.com/raslan/parallax/commit/f0922b8fd87100ebc1872fce2ff0242b4433caf4))
* **shows:** add cut points and per-show download options ([cff6824](https://github.com/raslan/parallax/commit/cff68249497c787925d942df13adaa7f07aa65d2))
* **shows:** add delete, download again and forget for show videos ([a6cba6c](https://github.com/raslan/parallax/commit/a6cba6cc7964c24ff181caa86cb1136a63177276))
* **shows:** add sources in bulk and list season numbers in use ([7f0d461](https://github.com/raslan/parallax/commit/7f0d461015a510841772bd64e340adb6f8e2a1a5))
* **shows:** add sources with probe, playlist picks, first-sync choice ([30c6f75](https://github.com/raslan/parallax/commit/30c6f75b583a951e8b83f992d9b0c13e73650468))
* **shows:** add the review page for held videos ([ce85c4e](https://github.com/raslan/parallax/commit/ce85c4e85d4a747a41ea93d2e95d8c2eb2bf71e5))
* **shows:** check season clashes up front and add sources in bulk ([0ed42fc](https://github.com/raslan/parallax/commit/0ed42fcefa52e4286e851fb42e7640919a8c0ca4))
* **shows:** choose to delete a source's videos when removing it ([feab2c4](https://github.com/raslan/parallax/commit/feab2c42ca063d39200adb212ec3aa36b48c4ede))
* **shows:** delete a show from its settings, keeping files by default ([ca61487](https://github.com/raslan/parallax/commit/ca61487f0c12350a230122326930d9429d256ccf))
* **shows:** delete a show, with or without its files ([0f30f64](https://github.com/raslan/parallax/commit/0f30f6452f2fb310f02e1c1165593f552ef79c7c))
* **shows:** delete a source's videos when removing it ([d4ef388](https://github.com/raslan/parallax/commit/d4ef388d37aa63777e07d33757e63648959733d6))
* **shows:** edit a source's settings from the show page ([94786ba](https://github.com/raslan/parallax/commit/94786ba206b628e53b93d8630011f17afd2bd1c8))
* **shows:** hold new videos for review and approve or reject them ([75e49f3](https://github.com/raslan/parallax/commit/75e49f37a5df7fdd579478ed2e4f49f467482c75))
* **shows:** ignore unavailable videos and serve the show poster ([04cbdfb](https://github.com/raslan/parallax/commit/04cbdfbb4fde55fa4572963a935dc178d47f1d9a))
* **shows:** move a source's existing videos from the edit dialog ([ab6a03f](https://github.com/raslan/parallax/commit/ab6a03f938ee8777380c54b68dad199a332441c4))
* **shows:** move episodes to a new or existing season from the table ([a8c16f2](https://github.com/raslan/parallax/commit/a8c16f2cc08ef9e2631d1383d05789377fd79e83))
* **shows:** move videos to a new or existing season and cut at a video ([673693c](https://github.com/raslan/parallax/commit/673693cd8f05f55f97caa864f3c54d714093601a))
* **shows:** pace show downloads with one shared pool and a wait ([34da2da](https://github.com/raslan/parallax/commit/34da2da9f5862dc2ac58d7af790cdc670f8fd46f))
* **shows:** preview and apply a season renumber for a source ([ed46734](https://github.com/raslan/parallax/commit/ed467344c328fbde028129b5b9264d35d880e686))
* **shows:** preview what changing a source would fetch ([2ab9aab](https://github.com/raslan/parallax/commit/2ab9aab53d5c1e3c3d9e738e8a9c50633dcee2ab))
* **shows:** reorder episodes within and across seasons in one pass ([cf3a3d8](https://github.com/raslan/parallax/commit/cf3a3d87d8dae00dcb1db8c7e59ac824d1410550))
* **shows:** select episodes and forget, delete or redownload in bulk ([34638fe](https://github.com/raslan/parallax/commit/34638fe0903263dd8f9c883906af174883f28c59))
* **shows:** show poster cards on the list ([f8e0046](https://github.com/raslan/parallax/commit/f8e00467c614d207702b255980fa7e2c1ac5a99c))
* **shows:** show sync progress, season episode list and sync buttons ([18435a4](https://github.com/raslan/parallax/commit/18435a4fc7c44158ed2d42185fd1fc3687d81696))
* **shows:** stage a drag reorder of episodes and save it at once ([8e1b4da](https://github.com/raslan/parallax/commit/8e1b4da75130a3ff257b139abebf96fbfc81e533))
* **shows:** sync new videos and file them into seasons ([791331f](https://github.com/raslan/parallax/commit/791331f779598c3c4156588062b05116b17b40d9))
* **site:** add the Observatory link preview image ([85e9d69](https://github.com/raslan/parallax/commit/85e9d69df71286f672df51f3745e5ff07806ac43))
* **site:** add the Observatory mark, sky and fixed-theme pieces ([c29a815](https://github.com/raslan/parallax/commit/c29a815b0b1cc6bde4324aec37f58ee564333900))
* **site:** add the Observatory page ([5d02b47](https://github.com/raslan/parallax/commit/5d02b47ca94d7d758748ed23c6b7427d865522f4))
* **site:** film Feed on vertical clips and add a phone library shot ([6b3343f](https://github.com/raslan/parallax/commit/6b3343f72a5d1bb30cad407d53c4eb44e9eed796))
* **site:** give the landing teaser the ringed O ([f7db778](https://github.com/raslan/parallax/commit/f7db7782f0c8daeedce16d524be724cda3f652a2))
* **site:** link Observatory from the nav and the landing page ([cf80daf](https://github.com/raslan/parallax/commit/cf80daf35eb1807c1b314961f3111336e865f6ec))
* **site:** pin capture shots to one theme and film the Observatory page ([533a773](https://github.com/raslan/parallax/commit/533a773bddc8f579b7730c0238dbf8508c7a0ee5))
* **site:** show Feed as a looping phone recording ([f06258d](https://github.com/raslan/parallax/commit/f06258d45bebfc0f3bdfc2352ce3ae5bbbac4814))
* **site:** stack Observatory screens as title, image, text with snap ([a5d0193](https://github.com/raslan/parallax/commit/a5d0193fcbb08663447f84df078470e45ee986fb))
* **thumbnails:** one lazy thumbnail pipeline for Files and Observatory ([a404ab2](https://github.com/raslan/parallax/commit/a404ab2fd27108c6d14a2f2af3d5abae45bee6ec))
* **thumbnails:** warm missing thumbnails in the background ([496e12a](https://github.com/raslan/parallax/commit/496e12a51d731a1d57fdea1d3dfa323e34267417))
* v5 libraries and files, one library and file experience ([296e90e](https://github.com/raslan/parallax/commit/296e90ef11928380521437ac0a5c53305d760467))
* **video:** put the video pages on the browse shell ([c988d3d](https://github.com/raslan/parallax/commit/c988d3d6f3c07b631482444b8434d7e4a6e32ec1))
* **viewer:** Live Photos and zoom in Parallax's image and video viewers ([2639365](https://github.com/raslan/parallax/commit/2639365586092afd04a6abb0e68e33489f90ff5c))
* **viewer:** pinch, wheel and double-tap zoom for photos ([e4e8da0](https://github.com/raslan/parallax/commit/e4e8da096bebe0b586ed643e67e03f8339602daf))


### Bug Fixes

* confirm download deletes in a dialog and tidy headings ([f4857eb](https://github.com/raslan/parallax/commit/f4857eb1ac6792743d64e4e10f76f559d2a4d75f))
* **downloads:** cut trimmed downloads exactly instead of at keyframes ([d18f400](https://github.com/raslan/parallax/commit/d18f400496beaeada2756be1ca2642fe359c4cdb))
* **downloads:** restore panel order after quality fields extraction ([757340f](https://github.com/raslan/parallax/commit/757340fad14de93b6cdf971dc294cd7b9aa4e46e))
* ignore Enter while an input method is composing ([8eb6bb0](https://github.com/raslan/parallax/commit/8eb6bb09865c31299439b29f81dae7d7837f9b0e))
* **image-compress:** ask about Live Photo clips in a dialog on Compress ([2861df5](https://github.com/raslan/parallax/commit/2861df5faa1745c4d490bf9e8173c8b30d1181a9))
* **image-compress:** word skips in the banner, not as an error ([1c745e1](https://github.com/raslan/parallax/commit/1c745e1208d6ad6d3053a79092c044c80e4a00dd))
* **jobs:** name each failed file and keep per-file results ([2c601bc](https://github.com/raslan/parallax/commit/2c601bcbe00d4f7d184bdfe26784c67414ce9ab8))
* label the remaining text fields and use the shared inputs ([c67bea1](https://github.com/raslan/parallax/commit/c67bea16be73a38562c0a1cd432833290a01222b))
* **libraries:** permanent folder ids, live check interval, v4 leftovers ([43d6587](https://github.com/raslan/parallax/commit/43d6587c3acbd4e9b072c8b7324eb7f3542991c3))
* make selection boxes, filter chips and headers work by keyboard ([1e47edd](https://github.com/raslan/parallax/commit/1e47edd2e04adea2edfa14007685b6cf13574e5d))
* name every slider and option field, using the shared inputs ([8b91169](https://github.com/raslan/parallax/commit/8b911691f78b20803d6dffafb986bf1f86468973))
* **observatory:** a tap on the backdrop closes the viewer on touch ([3f2c3b5](https://github.com/raslan/parallax/commit/3f2c3b564a44f7d376b730282a0450be356fac89))
* **observatory:** even out favorite folder cards and show only favorites ([bca806a](https://github.com/raslan/parallax/commit/bca806a7b62e79bffd6697adacda4cb9bd795e97))
* **observatory:** find files whose path mixes Unicode spellings ([0df1544](https://github.com/raslan/parallax/commit/0df1544857fe933e40b181003d98bc8cbd2c77b9))
* **observatory:** honour start folders and let them be cleared ([bae5289](https://github.com/raslan/parallax/commit/bae5289e87ce8fbfb91700234efa1eac61424d10))
* **observatory:** keep banner and folder card text readable ([a7be2b6](https://github.com/raslan/parallax/commit/a7be2b6e6545375246938a2cba13184da91c85f0))
* **observatory:** seek 5 s on every arrow focus, drop the video scrim ([7dbd190](https://github.com/raslan/parallax/commit/7dbd190702dab95fa9374a525a28a123e91a860c))
* **observatory:** size folder cards like photo rows and default to L ([7f43c4f](https://github.com/raslan/parallax/commit/7f43c4f37ee9bb9ca511340f94b9bb1de8ce2d75))
* **pages:** show why a duplicates delete or a history clear failed ([61de397](https://github.com/raslan/parallax/commit/61de39747b6eb0d86caf2f0f07b877e8e09c90c1))
* **player:** hide the video skin's dark gradient in both players ([7741e40](https://github.com/raslan/parallax/commit/7741e403408bddbca57135b6fcf87fe6766bfb7b))
* **player:** keep the video pinch anchored, double-tap resets zoom ([04bfb92](https://github.com/raslan/parallax/commit/04bfb92747174a263c7880e52ebedb8ed1d50157))
* **player:** stop and release audio when its player closes ([7eb0163](https://github.com/raslan/parallax/commit/7eb0163c0ff13995288c89d1251e68da301c9256))
* **review:** confirm motion deletes, pause Maintenance during downloads ([7c5f913](https://github.com/raslan/parallax/commit/7c5f913b00a74d5d6812c195e97719357d6ac9d1))
* **scan:** hand a library from the watcher to a scan between files ([389e50b](https://github.com/raslan/parallax/commit/389e50b744a7cf4e0ef5529b39879dd77868e305))
* **shows:** build move and cut confirm text from a server preview ([6df334d](https://github.com/raslan/parallax/commit/6df334dbb46e721ed621662d5fa0554c48bdeb99))
* **shows:** count finished downloads and list only running ones ([42530de](https://github.com/raslan/parallax/commit/42530de9d5e128bf7c29e09ba4afa4cad2a8888b))
* **shows:** default the base folder to /media/shows, open on a real path ([c10e273](https://github.com/raslan/parallax/commit/c10e273184d629e29e3fd9d6c8514659525abb9a))
* **shows:** file off the event loop, number channels oldest first ([13aefce](https://github.com/raslan/parallax/commit/13aefce2a431827d8341b47f4657c7948e2d0a3a))
* **shows:** fit long file names, scope sidecars, check seasons and links ([3b58538](https://github.com/raslan/parallax/commit/3b585387337e6392f55f9e76c84c945b24e53c56))
* **shows:** guard unsaved order, flag a stale layout, move rows by menu ([48d3766](https://github.com/raslan/parallax/commit/48d37667271612179dc0715fbb43f07c979aece1))
* **shows:** harden source removal errors, preview count and tests ([a9db562](https://github.com/raslan/parallax/commit/a9db5625032a71e07d0ccbbeede57357bd673405))
* **shows:** keep geo-blocked videos retrying, harden picker and poster ([be8174f](https://github.com/raslan/parallax/commit/be8174fe073bc66a01967cd1302f5ee739beb845))
* **shows:** keep multi-source adds consistent and seasons unique ([abce331](https://github.com/raslan/parallax/commit/abce331a42d990f0f6fc001073e3b520ce57e648))
* **shows:** keep sibling files on reject and report bulk approve skips ([ce63125](https://github.com/raslan/parallax/commit/ce6312594f25a6c15bf6d86f0f5539d0bbc6c87f))
* **shows:** keep the reorder stage until commit so a rollback works ([7fd5a82](https://github.com/raslan/parallax/commit/7fd5a820d250064c6a53db68e9da72938624fcba))
* **shows:** lock both ways, dry-run moves, create the base folder ([0ed4e40](https://github.com/raslan/parallax/commit/0ed4e40a47aacb1e527a79cf04df70d87beb46ee))
* **shows:** lock moves per show and check renumbered files first ([a4604c2](https://github.com/raslan/parallax/commit/a4604c2d68dc1ce4b0312a037e4ebdbf65e8d81c))
* **shows:** place the reorder button properly on phones ([5fbf821](https://github.com/raslan/parallax/commit/5fbf821ff02f360bfdeb24a86ce6689bf0cfc09e))
* **shows:** protect held videos, folders and numbers from sync races ([59b7445](https://github.com/raslan/parallax/commit/59b7445f064c8e4ccd844fb3be587d9703128754))
* **shows:** refuse download again for a video whose source was removed ([9719004](https://github.com/raslan/parallax/commit/97190045a8f743ade1a96d921d7f62ae341c4c96))
* **shows:** serialize source adds per show and clear stale row errors ([b1d82d3](https://github.com/raslan/parallax/commit/b1d82d3a83b05c601e5390fb79ff232a225b45fb))
* **shows:** show unfiled and failed videos, report partial adds ([e8630c9](https://github.com/raslan/parallax/commit/e8630c952611c182d5221d170165d4639e5baab5))
* **shows:** state move scope and disable moves while one runs ([415da4a](https://github.com/raslan/parallax/commit/415da4ad8410a1e9f498695f812c76deb17af270))
* **shows:** tidy sync cleanup, number reuse, failure reasons and checks ([eea2350](https://github.com/raslan/parallax/commit/eea23504ac4fff65d56dda97fdb0741bc22be52b))
* **shows:** type the section lists of the change preview ([fb1333d](https://github.com/raslan/parallax/commit/fb1333d9fa3abb03358de452da365ad2b37f9608))
* **shows:** wrap a long show name and keep review buttons in the card ([15aabe1](https://github.com/raslan/parallax/commit/15aabe17ed5448c1084bf7fffe8b9beb936527e7))
* **site:** centre the Observatory library image ([b3705e8](https://github.com/raslan/parallax/commit/b3705e87a0625aabdfd44410d3af9b3215b720d4))
* **site:** drop an eslint-disable the site never lints ([3f7d823](https://github.com/raslan/parallax/commit/3f7d823489d0581c952a632625600000155dfd25))
* **site:** orbit the star on the Observatory closing mark ([94691e2](https://github.com/raslan/parallax/commit/94691e24128a7183f8a3213e0f3bc5e15437dcad))
* **site:** seat the Observatory hero O on the text baseline ([d7b75ed](https://github.com/raslan/parallax/commit/d7b75ed1d3699b574573718f5d53b96ca702b654))
* **thumbnails:** rebuild rewritten files, keep none for forgotten rows ([1b37e0b](https://github.com/raslan/parallax/commit/1b37e0bc1b8d6d2fbb1a0853ec8354b0a2d192ab))
* **toolbox:** refuse a negative trim, an empty trim and mixed libraries ([60fda76](https://github.com/raslan/parallax/commit/60fda76f5c924c0f0801e326984cbd089ccb2f49))
* trap and restore focus in dialogs ([96de884](https://github.com/raslan/parallax/commit/96de88461a15930747e44d2a6b4d471f8b4c0224))
* **ui:** keep one top backdrop under both shells for the iPadOS blur ([e995361](https://github.com/raslan/parallax/commit/e9953611583a565cf39d4c21f1a1b90e8a1931b5))
* **ui:** keep the top backdrop mounted through sign-in too ([07019b3](https://github.com/raslan/parallax/commit/07019b3e7baaca975ff1328982931878186c87a9))
* **ui:** merge the iPadOS top blur fix ([ff61c2c](https://github.com/raslan/parallax/commit/ff61c2cb6845302b8562f0702f1647767ac649dc))
* **ui:** merge the sign-in top blur fix ([4872014](https://github.com/raslan/parallax/commit/487201410a84dc373e022df127030c2f9c24c8cc))
* **ui:** resolve accessibility lint findings ([7164799](https://github.com/raslan/parallax/commit/7164799e75fc4007a67454dd22bb2dcb422b720d))
* unfade accent links and give Observatory a page heading ([89d2efa](https://github.com/raslan/parallax/commit/89d2efabf50a423fc551a0e2aa93fd602c58d2d4))
* zoom photos and video gently and alike with the scroll wheel ([5fd1d4d](https://github.com/raslan/parallax/commit/5fd1d4d29e28ca124b556f885cf8541f93edb48f))


### Performance

* **images:** decode several files at once during a scan ([cc49f12](https://github.com/raslan/parallax/commit/cc49f1274e286a00ae1d1a9d1fa53d7013952106))


### Refactor

* **compress:** remove the unused Compression Estimators measurement ([c69041d](https://github.com/raslan/parallax/commit/c69041d19e143189f73f761113242999b1843cf9))
* **downloads:** extract quality fields into a shared component ([7aaf88a](https://github.com/raslan/parallax/commit/7aaf88a3ffebdb661c3996f777f47fb28d7ab9ae))
* **shows:** share the drag handle and sort sensors from Identify ([d017057](https://github.com/raslan/parallax/commit/d0170573ecccce4f360a6b7c55c0a77ceb57b92b))
* use shadcn tabs in Settings and a choice control for AND/OR ([bb49f71](https://github.com/raslan/parallax/commit/bb49f71bb8ff0d0c7e26dcb02d5ff52cd4c585d4))
* use themed tooltips on icon buttons ([f18d389](https://github.com/raslan/parallax/commit/f18d389d5150142a60f1ad7aa8f3e7028b0f7470))

## [4.4.0](https://github.com/raslan/parallax/compare/v4.3.1...v4.4.0) (2026-12-10)


### Features

* **audio:** name the m4a repackage on the toolbox page ([676e813](https://github.com/raslan/parallax/commit/676e813ff804357fde70a9a0f24241cd02d2e04d))
* **audio:** repackage opus into m4a in toolbox and compress ([13e214e](https://github.com/raslan/parallax/commit/13e214ebd099523dc15659025b92ce0fff9c032f))
* **compress:** add a QSV device family to the GPU pool ([45b7d2e](https://github.com/raslan/parallax/commit/45b7d2e674b944553d733c2076519b4f0ab41127))
* **compress:** add density-based estimator constants and module ([8d3eb2a](https://github.com/raslan/parallax/commit/8d3eb2a76d2c43d3119ff66b1a21db9b4a45f629))
* **compress:** estimate sizes from density and the active encoder ([322004a](https://github.com/raslan/parallax/commit/322004ac3472b564345241bd1d6ff22db91ab7bc))
* **compress:** mirror the density estimator in the page ([6d36454](https://github.com/raslan/parallax/commit/6d364540795dd6c40b35883247978ad7e77b0b9c))
* **compress:** show rough and about-the-same estimates ([c3c04f3](https://github.com/raslan/parallax/commit/c3c04f3e8fca8644882cf56bc62af134e673bd4e))
* **jobs:** show how long a finished job took ([2ba5930](https://github.com/raslan/parallax/commit/2ba5930e619241270b025147d9599f0d82b492f8))
* **observatory:** add a feed variant of the viewer ([61919b3](https://github.com/raslan/parallax/commit/61919b34b531c9308caa8fd74bf2e4ad189eef2e))
* **observatory:** carry a feed flag in the viewer state ([b420f8d](https://github.com/raslan/parallax/commit/b420f8d4eb693d6fadbb60f120aa1722f318d5f9))
* **observatory:** close the audio player ([f8b8bd7](https://github.com/raslan/parallax/commit/f8b8bd74da5ddfde5b81615d052570ec8655e134))
* **observatory:** control audio from the lock screen ([3350f54](https://github.com/raslan/parallax/commit/3350f545b61648f214cf6b30e570d6895b76eb88))
* **observatory:** drop the per-library rescan from settings ([f3daf58](https://github.com/raslan/parallax/commit/f3daf58a62e0b09abd427a19841926cf52aa16d2))
* **observatory:** feed text on top, loader fills the screen ([982f86b](https://github.com/raslan/parallax/commit/982f86bd531bc3a6d76f534bff9f19c25789b2ff))
* **observatory:** gather the grid controls into a view options sheet ([0bc0995](https://github.com/raslan/parallax/commit/0bc0995934921154f2d641dd70060a7590b6615c))
* **observatory:** move rescan into the header ([2b74588](https://github.com/raslan/parallax/commit/2b7458884cdd32c8260edf0a3afd45d4cf1ac1e0))
* **observatory:** open the feed from Library and Folders ([71c4471](https://github.com/raslan/parallax/commit/71c44717559b0b35a787ff12e562578cb43735fc))
* **observatory:** pin view options to the top while naming ([1e68c7e](https://github.com/raslan/parallax/commit/1e68c7eb7285bf9a88c25d87b11e7cafe8eea7a7))
* **observatory:** show the viewer's controls on a tap on touch screens ([5bf1ebf](https://github.com/raslan/parallax/commit/5bf1ebf56c2d4fa7d7333a683a0a23d82b6a93ab))
* **pwa:** add web manifest and home screen icons ([168d38b](https://github.com/raslan/parallax/commit/168d38b76ee7599a913bfb3999e78725b022ff94))
* remove faces from non-detection count ([d64c520](https://github.com/raslan/parallax/commit/d64c520b87f2d9af68616733a22c6cc0eabcb7bd))
* **review:** list detections in the viewer where nothing hovers ([d427cfe](https://github.com/raslan/parallax/commit/d427cfef3f3ccd281144c69fa6fae16dab352f72))
* **ui:** bundle Geist and Geist Mono as the app fonts ([478bd86](https://github.com/raslan/parallax/commit/478bd86f4016fd1133ad4474ff5ac171c1aec174))
* **ui:** keep the phone layout on short touch screens ([f4ad9cb](https://github.com/raslan/parallax/commit/f4ad9cb0b4dd08776a81789d6a9b9eaf46511433))
* **ui:** reveal cut-off names and greyed reasons on a tap ([a4f1c38](https://github.com/raslan/parallax/commit/a4f1c389dd17865517cdd95be5f76ffbae123a94))
* **ui:** show hover-only details on a tap where nothing hovers ([80e4180](https://github.com/raslan/parallax/commit/80e4180a4ab90e82fb0a0b7fff0a1c826a870c85))
* **ui:** switch between Parallax and Observatory from the tab bar ([bfb8bf2](https://github.com/raslan/parallax/commit/bfb8bf22ed38bb4a98ec344028492736474ebdfc))


### Bug Fixes

* **audio:** answer a resumed request for a playback copy with a range ([4719a52](https://github.com/raslan/parallax/commit/4719a520d8638d934cd8b9e32ad73a8eed71b837))
* **audio:** keep cover art through compress and toolbox ([2be73fe](https://github.com/raslan/parallax/commit/2be73fe9141ef37d94c333f40c84112183616790))
* **audio:** keep tags through compress and toolbox ([ab03dab](https://github.com/raslan/parallax/commit/ab03dabd9514f3227e4b8f32efcc1900aaedf0a5))
* **audio:** label the two dates of a stacked file row ([f390696](https://github.com/raslan/parallax/commit/f3906966fd7e3d50b8fbb2fe3eaab866d608f6db))
* **audio:** play files that state no length from a copy that does ([27b90f1](https://github.com/raslan/parallax/commit/27b90f19b07eb694da3598bd416c6d9ce7d3b58a))
* **audio:** play ogg opus as m4a so seeking lands where asked ([a6a0893](https://github.com/raslan/parallax/commit/a6a0893a51740d941f7a0116a468621bb8886a6f))
* **audio:** record the true length of audio files that state none ([620aa06](https://github.com/raslan/parallax/commit/620aa069082a5466a5f371d42059d1312bfb087c))
* **audio:** seek accurately in variable bitrate mp3 ([79a6922](https://github.com/raslan/parallax/commit/79a69229722f7e4171fea745b2ec7f5b72c89f39))
* **audio:** stretch the audio files sort on narrow screens ([d9cd645](https://github.com/raslan/parallax/commit/d9cd645d824a1c981cc99538270019ff6e3b8491))
* **auth:** fit login and setup to the phone screen ([64bdb3a](https://github.com/raslan/parallax/commit/64bdb3aa9a5eec8ea254ff042515d9a0d4b62ed7))
* **backend:** enable more ruff rules and fix what they found ([20acef9](https://github.com/raslan/parallax/commit/20acef99de472528913f7989d9a52925f2e6d40b))
* **browse:** keep names readable in the video file lists when narrow ([a38df70](https://github.com/raslan/parallax/commit/a38df7002a27bf648790e51108130733f892480f))
* **cleanup:** align the match toolbar on narrow columns ([d8688bc](https://github.com/raslan/parallax/commit/d8688bcd380a09f36cf1111c724b118b0426b5c4))
* **compress:** address review of QSV, VAAPI and the page estimate ([5d32dd7](https://github.com/raslan/parallax/commit/5d32dd753f937b1a3d11735021288cc2ec6b1568))
* **compress:** build working QSV and VAAPI encoder arguments ([e368b7f](https://github.com/raslan/parallax/commit/e368b7f4ce73a1ab70b4aa4af8c7560de0d46966))
* **compress:** capitalise About the same and raise its contrast ([5b67a99](https://github.com/raslan/parallax/commit/5b67a99dee01db0bc26bc8ca39f61638017a7dee))
* **compress:** crop odd-sized videos the encoder cannot write ([8ebdb72](https://github.com/raslan/parallax/commit/8ebdb72b273cb17f733f98494ea010e6c745400c))
* **compress:** keep 10-bit on QSV and VAAPI, recheck failed encoders ([7376b09](https://github.com/raslan/parallax/commit/7376b098815388ca6a8956e13408fb776fdbfea2))
* **compress:** keep the original when the new file came out short ([5b2ab98](https://github.com/raslan/parallax/commit/5b2ab983aaaf6e7641ae16267560ebfe1d816082))
* **compress:** leave out data tracks the container cannot hold ([a509e18](https://github.com/raslan/parallax/commit/a509e1880bb6430ac715442d029f50e6a7db2f45))
* **compress:** pick the first hardware encoder that actually runs ([911cf7b](https://github.com/raslan/parallax/commit/911cf7b8720d9354a38012af4f63021dce2d4b7f))
* **compress:** stop a cancelled job leaking its GPU slot and hanging ([703ab53](https://github.com/raslan/parallax/commit/703ab538367f835ff966ba8d64a4c8762928c117))
* **compress:** word the totals like the rows and flag rough guesses ([2c30be6](https://github.com/raslan/parallax/commit/2c30be66e76979f4aa66e4a8ac87a0acbf89681c))
* **deps:** update packages with known vulnerabilities ([abf1b42](https://github.com/raslan/parallax/commit/abf1b42889d4a5f946d51197574b0da9602baa19))
* **downloads:** stack queue rows and show play on touch ([8ab1d29](https://github.com/raslan/parallax/commit/8ab1d293ecde60128373f5ba464840fcf05c4528))
* **duplicates:** keep audio copy rows framed and readable on phone ([ade2ddd](https://github.com/raslan/parallax/commit/ade2dddfb6db3d6074082aefd1359d30273e71bb))
* **duplicates:** make play, copy path and ticks work by touch ([e8d32cc](https://github.com/raslan/parallax/commit/e8d32cccefa832642024df924fbe5551407bf70f))
* **duplicates:** name the live photo clips in the quarantine ask ([56dc61e](https://github.com/raslan/parallax/commit/56dc61ea9ac1ab2c0c3fe1135693dfa81a61a20f))
* **frontend:** report failed scan starts and mark background promises ([ac222bb](https://github.com/raslan/parallax/commit/ac222bb0f5ce846f5317ca91e40115c9dc87fb86))
* **galleries:** do not try another backend after a stalled run ([0502025](https://github.com/raslan/parallax/commit/050202569f5d281d26850148632f91f3da7d4d23))
* **galleries:** never leave a killed download under its final name ([b30d1a1](https://github.com/raslan/parallax/commit/b30d1a1a76e95f0f34e35f4bcaf2ec2afcc92da5))
* **galleries:** remove unfinished files after a video download stops ([0bce2dd](https://github.com/raslan/parallax/commit/0bce2dd3e0caf7a58c54da0302b96f4e5600300f))
* **galleries:** stack queue rows and keep list controls on screen ([dc82a53](https://github.com/raslan/parallax/commit/dc82a5385af54def65ed141c6847ada3be1f7571))
* **galleries:** stop a forced cancel deleting a finished download ([ec9b1f4](https://github.com/raslan/parallax/commit/ec9b1f4d8c8c23560fd6b3f556d96be8f9e18958))
* handle 10-bit video where the GPU cannot write H.264 ([249fa15](https://github.com/raslan/parallax/commit/249fa152f6ec959899af6b59fefb373d383adec8))
* **home:** keep the dashboard within the screen width ([b0821de](https://github.com/raslan/parallax/commit/b0821de30bf516e0a27a891ce2f99c72b504cc92))
* **home:** open the savings read-out with a tap ([62a6f28](https://github.com/raslan/parallax/commit/62a6f2803465a2fbb9631ca9fc86b0965087ffa6))
* **home:** put Right now under the header on phone ([e1e268a](https://github.com/raslan/parallax/commit/e1e268ad1ff080354a920e7f55fbc08429aa7286))
* **identify:** show file names and fit the pickers and preview on phone ([3dd6c5c](https://github.com/raslan/parallax/commit/3dd6c5cb52d17e5c9444080b95f060bf5ed8dd3d))
* **identify:** stack the setup panels where three do not fit ([fa35f2d](https://github.com/raslan/parallax/commit/fa35f2df9cfa5930a709f34002a6c4ba5f80cd66))
* **image-compress:** open the Live Photo prompt in a sheet on phone ([26164e8](https://github.com/raslan/parallax/commit/26164e858ae540eb59f6cbdf6016d7ee54868091))
* **image-compress:** say what the lone estimate spinner waits for ([c1f89e3](https://github.com/raslan/parallax/commit/c1f89e339c1e5181728ce1db4344925f94d48e81))
* **images:** ask before quarantining from the grid and Content Review ([95480d8](https://github.com/raslan/parallax/commit/95480d83fccafefbc9a5978b8617b4db7bfe9580))
* **images:** fit the browse toolbar on narrow screens ([0c0b924](https://github.com/raslan/parallax/commit/0c0b9247aae5eada0dbe511d737f0a83835adc4d))
* **images:** keep the original when a new image cannot be moved over it ([959885d](https://github.com/raslan/parallax/commit/959885d9d0b757a0aea3fef03b9ab4faca217d72))
* **images:** leave no partial upscale copy when its move fails ([99eb272](https://github.com/raslan/parallax/commit/99eb2724efdfe09e5a3cd336fb29887e50e9de77))
* **images:** name the Live Photo clips in Content Review's ask ([54906cd](https://github.com/raslan/parallax/commit/54906cd8969b66534588b6832dbddbbd3f47be02))
* **jobs:** give the job text the row width on a phone ([6303794](https://github.com/raslan/parallax/commit/63037947f6f1ee7001e562bba52de11e67e9c0e5))
* **jobs:** kill silent ffmpeg on cancel in audio and splice ([2372618](https://github.com/raslan/parallax/commit/237261810805e08bd8145844d799992de3ea7961))
* keep the source when a result cannot be moved into its place ([3b88b11](https://github.com/raslan/parallax/commit/3b88b11f02d7b3ede0b4ee5d3e52a0573aa84bbf))
* keep video cover art in toolbox, splice and compress ([5c054a6](https://github.com/raslan/parallax/commit/5c054a6e43c657f94da95cf65d5b1f2ad7cc97ef))
* **libraries:** fit the libraries pages on a phone ([5aee9e0](https://github.com/raslan/parallax/commit/5aee9e02a78650df0c4141db53081b33c6e7b7ed))
* **lists:** return every file and image, and virtualize long lists ([a3401b3](https://github.com/raslan/parallax/commit/a3401b30f79f8519820fac8ffdc1a32c845da8d7))
* **observatory:** declare audio playback to the system ([5dc0312](https://github.com/raslan/parallax/commit/5dc0312fd7a14253d893f64e54605936eb315f01))
* **observatory:** follow a length the browser corrects while paused ([a83f86d](https://github.com/raslan/parallax/commit/a83f86d5da72298c55438a13c3e3539034718757))
* **observatory:** keep long folder names inside the screen ([84537e6](https://github.com/raslan/parallax/commit/84537e602e8c2ad0305589d0f88ec90634bf7112))
* **observatory:** keep the current thumbnail in the viewer's filmstrip ([7736d5b](https://github.com/raslan/parallax/commit/7736d5b9ec057b674bb785cf9e11725126c5e02e))
* **observatory:** keep the full screen player above the tab bar ([22faa21](https://github.com/raslan/parallax/commit/22faa218641141e7bf43964a923d5a7e52fc91f7))
* **observatory:** keep the per-library rescan in settings ([11276a1](https://github.com/raslan/parallax/commit/11276a16b1bb785e2eed9af936efd20ddbe1bc57))
* **observatory:** keep the viewer's arrows under a finger ([1885870](https://github.com/raslan/parallax/commit/18858703456aebac18b1a8460355b764b377bf66))
* **observatory:** keep toasts clear of the audio dock ([a9649dd](https://github.com/raslan/parallax/commit/a9649ddb4f2e03d4f7016f36b3f6994b9b22a9f2))
* **observatory:** prepare the next recording while one plays ([c38a27e](https://github.com/raslan/parallax/commit/c38a27edb70aeb8c54a931c7f096006c141aa256))
* **observatory:** redraw the waveform as soon as a file changes ([10f332f](https://github.com/raslan/parallax/commit/10f332ff8997dcb1b8a7aa4780d46766189c2a3d))
* **observatory:** redraw the waveform when a file keeps its date ([2fee2cc](https://github.com/raslan/parallax/commit/2fee2cce360f60c9b952db3d63473c356b1484ae))
* **observatory:** size the feed video to fill the screen ([826c23f](https://github.com/raslan/parallax/commit/826c23fb7f95feff02523fae240e211a829e860b))
* **observatory:** size the feed video to the screen from its first frame ([48d45d1](https://github.com/raslan/parallax/commit/48d45d13fd6a0dc059f392a9062f4a61613f8eb5))
* **observatory:** take the media keys only while audio is queued ([c4261e1](https://github.com/raslan/parallax/commit/c4261e140286c9b59c29214636c92301af9c0dad))
* **organize:** keep folder names and file columns readable on phone ([55c1c7f](https://github.com/raslan/parallax/commit/55c1c7f8c6784124c3903511ce4a43b3260aa9fd))
* **organize:** keep the tag sheet footer clear of the toast ([c1267b0](https://github.com/raslan/parallax/commit/c1267b00863f89bb7c9dbdbd7abafd2bb81e75bb))
* **organize:** measure stacked rows without padding the list lacks ([f7eb112](https://github.com/raslan/parallax/commit/f7eb112c4699f86522b15fd7d228fda9de4d4597))
* **organize:** show the chosen tag columns in stacked rows ([97481b1](https://github.com/raslan/parallax/commit/97481b124ec7429092144c5969a57e8df161dacf))
* **originals:** confirm a permanent delete and show its errors ([e2e2c85](https://github.com/raslan/parallax/commit/e2e2c85652d916b07f974ff18aa19dcb8d752d13))
* **originals:** keep a video of another container when restoring ([033d643](https://github.com/raslan/parallax/commit/033d64301bbe39d488691a207f1d59b24dbb170d))
* **originals:** keep every version when a file has several backups ([c1fccea](https://github.com/raslan/parallax/commit/c1fccea58ae54cb71125e1739cf92ccb49860393))
* **originals:** leave an audio copy Compress did not make on restore ([96f574f](https://github.com/raslan/parallax/commit/96f574f82d80447c193399f3edd2669103694d5f))
* **originals:** list again after a failed restore or delete ([1934bd8](https://github.com/raslan/parallax/commit/1934bd8c566aad3d40607d3ebc97315669839118))
* **originals:** never delete a file of another extension on restore ([3819131](https://github.com/raslan/parallax/commit/38191315c9f0a66cd26a18d7a8f7ad46ca7e123c))
* **originals:** never move a kept file that no job could have made ([f90ded4](https://github.com/raslan/parallax/commit/f90ded4f280aef88efaddc7376da117cfd624e4f))
* **originals:** never overwrite an earlier backup ([fa98c23](https://github.com/raslan/parallax/commit/fa98c23b59b6617129acf287b5fa055f491d2c2e))
* **originals:** show restore failures and say what a restore replaces ([81f6b4e](https://github.com/raslan/parallax/commit/81f6b4e5fcbeeb0bcea870740062b3e5fbf6a7dd))
* **originals:** stack originals and quarantine rows when narrow ([64fcd9a](https://github.com/raslan/parallax/commit/64fcd9ad72a4ce36c8cf08d009ce19135ff5080b))
* **player:** convert hev1 video for browsers that cannot play it ([c950ed4](https://github.com/raslan/parallax/commit/c950ed48e1ac8848096ef11a441364fe9e7249fd))
* **player:** keep the player and image viewer in the safe areas ([f185520](https://github.com/raslan/parallax/commit/f185520e534d0e7a2aa9540cb9f829cf6edb06e6))
* **query-builder:** keep the field menu and clause remove on screen ([0d548ba](https://github.com/raslan/parallax/commit/0d548ba09f773d16063787877770e92a12221f4a))
* refuse a job whose output name another file already has ([390ce69](https://github.com/raslan/parallax/commit/390ce698b1ee363955fa630005a49cc2eec25b72))
* **settings:** confirm the purge in the shared dialog ([cd37568](https://github.com/raslan/parallax/commit/cd37568d09bc6378816046e159073d4feba6af12))
* **settings:** fit the cards and controls to a phone ([cb16736](https://github.com/raslan/parallax/commit/cb167369543e513f9406438e98175e6aaa4d360b))
* **settings:** pick the tab from a dropdown on phone ([c81b498](https://github.com/raslan/parallax/commit/c81b4987ef822e704ae23e7cf28acdcaaf378849))
* **settings:** scroll the tab strip instead of the page ([dab5137](https://github.com/raslan/parallax/commit/dab5137581f352fff7151f1aaf460aed4a212e15))
* **splice:** fit the merge sheet to a touch screen ([db74779](https://github.com/raslan/parallax/commit/db747795312fdbe9c6ab91c98b6ce838e319e057))
* **splice:** sort the merge list from a dropdown at every size ([f4d9477](https://github.com/raslan/parallax/commit/f4d947798692456fa05739da4344ca9abda5b35a))
* **splice:** sort the phone merge list from a dropdown ([d62e89c](https://github.com/raslan/parallax/commit/d62e89c76ba2923c2a0a752525ecfdb5696c38a3))
* **subtitles:** give titles, matches and activity room on phone ([73b6b2e](https://github.com/raslan/parallax/commit/73b6b2e54d7bf8103aeeadaf0817585192785dfe))
* **subtitles:** keep Browse and Rescan beside the folder on tablet ([9a7dc92](https://github.com/raslan/parallax/commit/9a7dc923d6ccde4030a942e8b82586d120aa2072))
* **subtitles:** let cancel stop a running sync engine ([cb27083](https://github.com/raslan/parallax/commit/cb27083d695e7bf3e4feec6057224890da6f82cc))
* **subtitles:** stop calling hearing impaired a column ([06df58a](https://github.com/raslan/parallax/commit/06df58aa3bc1fd7f6e75ddb053a76397cc15ae2a))
* **toolbox:** finger-size the fix chips and keep their menu on screen ([a8dfae1](https://github.com/raslan/parallax/commit/a8dfae16ea11f5baa6782ce9322a364e5095c772))
* **toolbox:** keep 10-bit on VAAPI and crop odd sizes on NVENC ([f53a195](https://github.com/raslan/parallax/commit/f53a1957b4b9ca7094e31f109ce9d3f4d8feef50))
* **toolbox:** keep codec, bit depth and sample rate in audio fixes ([45ceaa8](https://github.com/raslan/parallax/commit/45ceaa84215939094128274520e51cbe52ad248a))
* **toolbox:** keep the data tracks the output container can hold ([15ca358](https://github.com/raslan/parallax/commit/15ca35856dd67d8a80193382c73d0181337acbb1))
* **toolbox:** keep the fix editor popover inside the screen ([dc0319a](https://github.com/raslan/parallax/commit/dc0319a37ee0faba9aa21254094b38a73d9637fe))
* **toolbox:** make cancel reach the GPU retry and free slots once ([be18624](https://github.com/raslan/parallax/commit/be1862427ec396dbbaec923433f1bef2c11ca6bf))
* **toolbox:** size a trim from the packets and check the result first ([6def76a](https://github.com/raslan/parallax/commit/6def76ab749c8b9e40e6f0b92644163638970de8))
* **toolbox:** start a copy trim on the keyframe asked for ([992a020](https://github.com/raslan/parallax/commit/992a020a6e45c34c62885c408977f68e966a9d3d))
* **toolbox:** start an mpeg-ts trim where it was asked to ([4ea1873](https://github.com/raslan/parallax/commit/4ea1873fe5fc5ecd61ecd0b283e9a7d20adb536e))
* **toolbox:** upload frames the GPU cannot decode on VAAPI ([b7af5f8](https://github.com/raslan/parallax/commit/b7af5f81919ce4afdffaefadcf8275359aac97d8))
* **ui:** align the phone selection bar to one pair of edges ([410bdf6](https://github.com/raslan/parallax/commit/410bdf63f620be29540519e91fdd0f4823fa0a18))
* **ui:** block overscroll on touch screens only ([7a533ca](https://github.com/raslan/parallax/commit/7a533ca1432e7be210e9e2ee7d04f48518229af4))
* **ui:** compact the selection bar on phone ([d631de9](https://github.com/raslan/parallax/commit/d631de9bcac6de9a577ed1854001146f0e33aee3))
* **ui:** end wrapped file toolbar lines together ([76a513e](https://github.com/raslan/parallax/commit/76a513e021dac1c58cf8c602c51f2e0a9e2845ec))
* **ui:** enlarge select links and wrap long job errors on phones ([db19705](https://github.com/raslan/parallax/commit/db197058ed691ac6c872e577afb9d338337098a6))
* **ui:** fit stat strips and long names on narrow screens ([8726339](https://github.com/raslan/parallax/commit/8726339dafd8346b97e49de2a964f5f3e1013ea4))
* **ui:** fold an open filter after the outside click lands ([ae79adb](https://github.com/raslan/parallax/commit/ae79adb66622e3bf36fbbdb3c91a68f436bda3f3))
* **ui:** give settings sheets finger-sized controls ([64ca33d](https://github.com/raslan/parallax/commit/64ca33d0dc3ba0cf165448addb68f6f9c4e73411))
* **ui:** give shared controls finger-sized targets on touch ([204a7d8](https://github.com/raslan/parallax/commit/204a7d8899b99670a733902c51d0692f2c3a8207))
* **ui:** give the folder list the room a small screen has ([5dc0dbb](https://github.com/raslan/parallax/commit/5dc0dbbf24b6a27c5128e3f4fb9c9aa1b7ef7029))
* **ui:** give the option hint a button of its own ([16df66e](https://github.com/raslan/parallax/commit/16df66e18b2145d377cd03267c0df1126d6f2a46))
* **ui:** head stacked file lists over the names they sort ([190829d](https://github.com/raslan/parallax/commit/190829d0f3107f30b1b86b6a02e93ca4b6ed7eee))
* **ui:** keep dialogs and sheets inside a phone screen ([0d9d089](https://github.com/raslan/parallax/commit/0d9d08973f597bbb130ec2b4b1187f0ead20b517))
* **ui:** keep the jobs popover off the screen edge ([d21ece2](https://github.com/raslan/parallax/commit/d21ece2da87b63e954a23aae45d3ffa082641ca1))
* **ui:** lay out the file toolbars to shared edges ([7c0bf51](https://github.com/raslan/parallax/commit/7c0bf518046490a1c4fad1d2776a9c948df4a527))
* **ui:** let a long option detail wrap under its label ([3f92ad5](https://github.com/raslan/parallax/commit/3f92ad51169775a619e8cce96c742d6a5cb0bcbd))
* **ui:** let callers override the safe-area utilities ([a010525](https://github.com/raslan/parallax/commit/a01052524cc309ee164a8abc1ea17d1f15b0c4d3))
* **ui:** let nothing show under a sheet's sticky footer ([8dffbf8](https://github.com/raslan/parallax/commit/8dffbf86798c4c3a591a13f0478a85da778391f0))
* **ui:** let settings sheets grow on a phone on its side ([a69bb83](https://github.com/raslan/parallax/commit/a69bb834b184ca2ccda9a80e8c9c45c978587879))
* **ui:** let the last row scroll clear of the selection bar ([9d5c924](https://github.com/raslan/parallax/commit/9d5c92498ae0f76fb66d457efe2d968ae476e332))
* **ui:** never wrap the settings bar onto a line starting with a dot ([c5e53b7](https://github.com/raslan/parallax/commit/c5e53b7062fa796237028c3dec5144902ee75b24))
* **ui:** outline the phone Clear on the right and add a result lead ([a473245](https://github.com/raslan/parallax/commit/a473245e162a1d4baf0527cbdf0dd55e7bd66139))
* **ui:** put list row columns under the name on phones ([73c2f53](https://github.com/raslan/parallax/commit/73c2f538d6c959387e5372a287e563238c063170))
* **ui:** respect iPhone safe areas, input zoom and page bounce ([7f01ced](https://github.com/raslan/parallax/commit/7f01ced1b0bacdc4f776dab16d8e3b73508b3e0f))
* **ui:** restore class names merged in shared controls ([7d44511](https://github.com/raslan/parallax/commit/7d445115818f1de06287acdfcc5a09e5105cae9d))
* **ui:** restore the header search button's colour and touch width ([d125a2b](https://github.com/raslan/parallax/commit/d125a2b59c27b66ae046c0a9ad8725718fc73673))
* **ui:** scroll file pages as a whole on phone ([706d573](https://github.com/raslan/parallax/commit/706d573645cd9a76f712db55e09f73ec86f98e4e))
* **ui:** show the server's message instead of the raw error response ([96645b5](https://github.com/raslan/parallax/commit/96645b5bdd16d18a5ef46676d1404067a29110fd))
* **ui:** size the touch view switch like the controls beside it ([5dcb37d](https://github.com/raslan/parallax/commit/5dcb37d505ab3dfc3e386f39f879e91fef4941ed))
* **ui:** stack file rows on narrow desktop lists too ([dcb87de](https://github.com/raslan/parallax/commit/dcb87de34f90223a20b124e7f4f3dcbfabea40a3))
* **ui:** stack file rows whenever the list is too narrow for columns ([5ece1c1](https://github.com/raslan/parallax/commit/5ece1c1b95a28b690a8bb7354dfe8d51273a4a20))
* **ui:** stop settings summaries being cut off on phones ([b2a70cd](https://github.com/raslan/parallax/commit/b2a70cdce8aaa39df4cfc458be48081416cf84cf))
* **ui:** word the phone selection bar result as "after:" ([91a9aa7](https://github.com/raslan/parallax/commit/91a9aa7770c217874fd2b81b94786b7a4a3c9fee))
* **ui:** wrap a selection bar wider than the screen ([e9ee7f8](https://github.com/raslan/parallax/commit/e9ee7f8e0be3cecea3538dabc69b85da81b90d7d))
* **ui:** wrap the keep originals hint when it is squeezed ([81abce2](https://github.com/raslan/parallax/commit/81abce2e79480e7d83d6da2b8bfd54ba39f2cac7))


### Refactor

* add comment rule in CONVENTIONS and trim unnecessary comments ([615a2e7](https://github.com/raslan/parallax/commit/615a2e7bf51db276583b344b7a38218c74d7f700))
* **audio:** keep the compress estimate and skip rule in one place ([29d3f67](https://github.com/raslan/parallax/commit/29d3f6728b91299f96ebae61da00a54d16531b7d))
* **compress:** estimate sizes in the page, drop the backend copy ([2a78118](https://github.com/raslan/parallax/commit/2a78118459444e4bab84b06e6dd0d840c6d9dae0))
* **downloads:** use the shared dialog for pasting cookies ([b6d288a](https://github.com/raslan/parallax/commit/b6d288a98d93d71eacee1db946fab60f69b374e4))
* **jobs:** add kill_on_cancel watchdog for child processes ([1f4f03f](https://github.com/raslan/parallax/commit/1f4f03f21fe1944d650ded7a05665cb000b48ba9))
* move the query builder's clause wording to lib ([8cab06e](https://github.com/raslan/parallax/commit/8cab06ede92a0dfd953c44555e4ed7f5e4bfd621))
* **observatory:** drop the chips that repeated the sheet ([bf6a491](https://github.com/raslan/parallax/commit/bf6a491c8443e2979a4a6231dc087069d7cc05fd))
* **observatory:** share swipe detection between axes ([e87f40c](https://github.com/raslan/parallax/commit/e87f40ccf37731834f37eb21f42a6b3e629dea8d))
* **observatory:** size the feed video from one fill prop ([67d2f7f](https://github.com/raslan/parallax/commit/67d2f7fcc20d396f547ccc6a5c6a1aaa938f9705))
* **observatory:** split viewer bars, lift feed chrome over controls ([7318f54](https://github.com/raslan/parallax/commit/7318f547db34335eedfba62281ce4c15b2a5f7f0))
* remove all comments from tests using uncomment ([66658ae](https://github.com/raslan/parallax/commit/66658aec113ef1c9ef4947ae9458d17be9b06201))
* run uncomment against 250 more files ([4e7b7f2](https://github.com/raslan/parallax/commit/4e7b7f2227d894f9791a2bb0d4995f3c91a06959))
* **ui:** derive both bottom bar heights from one token ([66338c9](https://github.com/raslan/parallax/commit/66338c94678d35c122f7cca378ec6c4125644b1b))
* **ui:** drop the scroll class panel sheets already have ([fc160fb](https://github.com/raslan/parallax/commit/fc160fb28bde5d8c1df3b65de5b49c05a9a77ab1))
* **ui:** measure the selection bar with the shared height hook ([1c8b7b2](https://github.com/raslan/parallax/commit/1c8b7b2a5f1e34c96e3357ad06c655b20d8ab519))
* **ui:** share the bottom bar tab classes ([b78d4e8](https://github.com/raslan/parallax/commit/b78d4e8c819a36defd25952ece2107f65fb79d26))

## [4.3.1](https://github.com/raslan/parallax/compare/v4.3.0...v4.3.1) (2026-11-30)


### Bug Fixes

* bring docs up to date for Observatory ([88f4c54](https://github.com/raslan/parallax/commit/88f4c54b5e9caf75755b93dfad18529721668efd))

## [4.3.0](https://github.com/raslan/parallax/compare/v4.2.1...v4.3.0) (2026-11-30)


### Features

* **compress:** audio options and audio-aware size estimate ([e1a3d56](https://github.com/raslan/parallax/commit/e1a3d560afd5f5ff999d18e235d3ca3687a24d03))
* **compress:** choose per-track audio handling, auto by default ([34432a0](https://github.com/raslan/parallax/commit/34432a0fd38e8b742288da75d2411837b7278fc8))
* **compress:** mark GPU encode failures and keep the failed files ([1aecd7d](https://github.com/raslan/parallax/commit/1aecd7dfd39c90fd7065eef14277cfb946c91ab3))
* **dates:** add a shared reader for embedded content dates ([87d1819](https://github.com/raslan/parallax/commit/87d1819e2c39b7bf0f08b9bbfff3ae90abe08a24))
* **dates:** read year-month, hour-only, slash and RFC 1123 dates ([02af2cc](https://github.com/raslan/parallax/commit/02af2cc75dc4665fe5dac1ecda70a98c9f423179))
* **downloads:** segment fix, embed options and download log lines ([1ba57ac](https://github.com/raslan/parallax/commit/1ba57ac1a9215ab183082420c0b8bfb1218d4889))
* **duplicates:** compare content date or date modified ([7605ab3](https://github.com/raslan/parallax/commit/7605ab3b8686b59d638009db14186078b9e82397))
* **files:** sort and filter by content date, added and modified ([25ad631](https://github.com/raslan/parallax/commit/25ad6312f9162098c1c04af320e602ad903b107e))
* **galleries:** let a list supply the only base directory ([6a8356d](https://github.com/raslan/parallax/commit/6a8356db89c142e8f580fb611157d3247f5e72d1))
* **galleries:** set a URL list's base directory in options ([fdfe6f1](https://github.com/raslan/parallax/commit/fdfe6f1562f73bfdb1aeaa073d0e36e34d7bfba4))
* **galleries:** store a base directory per URL list ([00e793c](https://github.com/raslan/parallax/commit/00e793cab97593e06a1fff51e6684210a4863158))
* **identify:** add tv year, subs folder adoption and season control ([2f503d1](https://github.com/raslan/parallax/commit/2f503d16b3d9641d152838c163131c1fda2077c3))
* **identify:** adopt subtitles from subs folders ([bbc7c92](https://github.com/raslan/parallax/commit/bbc7c92b066c8163150d2db5216573acdfab9acb))
* **identify:** list subtitles that could not be placed ([0bf129f](https://github.com/raslan/parallax/commit/0bf129f6a91162de3fb2240bbc2d312ae053a7f8))
* **identify:** put the year in tv folder and file names ([0df2a22](https://github.com/raslan/parallax/commit/0df2a228ed2090d453e8a311df88fde54012ac68))
* **identify:** reorder and renumber custom seasons ([1546b25](https://github.com/raslan/parallax/commit/1546b25b7e0abc39176452cb674e869b0e47e2bd))
* **images:** add a batch lookup for Live Photo clips ([bfdb3d7](https://github.com/raslan/parallax/commit/bfdb3d771620e9cf20780e9b15be06d928c2e146))
* **images:** add a sampled savings estimate for image compress ([7cca2e1](https://github.com/raslan/parallax/commit/7cca2e1d6689034537ba56f7df4d93c7997d7abe))
* **images:** add the image compress api client and routing ([174fb88](https://github.com/raslan/parallax/commit/174fb88bdae9515fd1470f3e987d85e67c29b712))
* **images:** add the image compress encoder ([b8afce5](https://github.com/raslan/parallax/commit/b8afce5b9d2a895d0a607a8840f2cd1f2eba2cdd))
* **images:** add the image compress job ([cba7911](https://github.com/raslan/parallax/commit/cba7911e399e6a123f7c2465c3c28d8414c6d09c))
* **images:** add the image compress page ([1189030](https://github.com/raslan/parallax/commit/1189030da3f512b4cb636170d1849d716105918f))
* **images:** add the image compress planning helpers ([dcf3fb8](https://github.com/raslan/parallax/commit/dcf3fb89b5107f2db84d9620e0c7ea1677e91696))
* **images:** add the image compress start route ([c5a1929](https://github.com/raslan/parallax/commit/c5a192951cef9deb49e871af92803a3a759d85b9))
* **images:** confirm and explain restore, report skipped images ([12cfa53](https://github.com/raslan/parallax/commit/12cfa535a4964f226ce92d558a8ba1db865dacbf))
* **images:** find the clip paired with a Live Photo ([8735265](https://github.com/raslan/parallax/commit/87352651f0a348fb4ee6062c820a261c08e978d2))
* **images:** merge image compress ([eb64380](https://github.com/raslan/parallax/commit/eb64380cdfc395a9955a028d9581f6cb3e9e38d9))
* **images:** move and delete Live Photo clips with their photo ([80f0ac2](https://github.com/raslan/parallax/commit/80f0ac24d6c984f796d819eb013a7c32e947bc5d))
* **images:** pair Live Photo clips with their photos ([04bfb4b](https://github.com/raslan/parallax/commit/04bfb4b79848b1cad58cf8d01457c4980a5dc68f))
* **images:** quarantine, restore and delete a Live Photo's clip with it ([319adbc](https://github.com/raslan/parallax/commit/319adbccd219948fa3b4f5227f834b6de8f661eb))
* **images:** report when the Live Photo lookup has settled ([cda896c](https://github.com/raslan/parallax/commit/cda896c0fa70c8299a94f70da7870a7b0084b848))
* **images:** scan HEIC, HEIF and AVIF and read their EXIF ([c1147b8](https://github.com/raslan/parallax/commit/c1147b884adf519170c9be7717d0f3c56a5d9d7c))
* **images:** show a LIVE badge and clip counts for Live Photos ([f3887b2](https://github.com/raslan/parallax/commit/f3887b220c8cff23ae9b0fc9b4262b0d0610de58))
* **images:** show HEIC and HEIF in the viewer as on-demand JPEG ([7aa1d5e](https://github.com/raslan/parallax/commit/7aa1d5ebb93003b148aa91db03c292d0135a1352))
* **images:** sort a photo with no embedded date by its mtime ([30e9f91](https://github.com/raslan/parallax/commit/30e9f91764b5fc0c8be455c162ab4d058815c9f7))
* **images:** tell users a Live Photo's clip goes with its photo ([08d8ee0](https://github.com/raslan/parallax/commit/08d8ee053aaeca4343cee61ad39decf3d656271e))
* **jobs:** retry a GPU-failed job on the CPU from one route ([a95c033](https://github.com/raslan/parallax/commit/a95c033668f535e5e7262a596250268bfc7d96a7))
* **observatory:** add a Refresh data button to each library ([4e52a88](https://github.com/raslan/parallax/commit/4e52a8811c91e52110e54bb06f70c4748cd75873))
* **observatory:** add an all-files read per library ([5cbe144](https://github.com/raslan/parallax/commit/5cbe1446d8ad0ff5e1cfea9f398caac6748d8014))
* **observatory:** add favorites, aliases and covers ([aad153e](https://github.com/raslan/parallax/commit/aad153e72315850daf956c78682bbde26a57ee55))
* **observatory:** add folder covers and cover colour ([cf339df](https://github.com/raslan/parallax/commit/cf339dff04227c1576b900976b357bef93b5acd5))
* **observatory:** add justified rows ([66464cf](https://github.com/raslan/parallax/commit/66464cfbfcdcd3e388a88fa87997f41c35ca02c4))
* **observatory:** add marks and the Parallax-side entry ([b065406](https://github.com/raslan/parallax/commit/b065406ae0e7ccbfbf3c111f5d368ee5bac2e13a))
* **observatory:** add the audio dock and player ([9a20ee1](https://github.com/raslan/parallax/commit/9a20ee18cd8a2c3f02e4b086b907338736cf8cef))
* **observatory:** add the audio engine and player hook ([b20fd72](https://github.com/raslan/parallax/commit/b20fd72a6e098571b4a40d8a6857590b8486ffaa))
* **observatory:** add the catalogue and user data routes ([c53ffa9](https://github.com/raslan/parallax/commit/c53ffa90d78c3e8f73952c1abdcd9fdefb292dbb))
* **observatory:** add the database and user data ([eccd315](https://github.com/raslan/parallax/commit/eccd3156ecac859d636aa7057ed09c32ebf16eb0))
* **observatory:** add the folder picker and scan status ([9da9513](https://github.com/raslan/parallax/commit/9da951327576d5c0e2c39109075c4ce7e59969ca))
* **observatory:** add the Library page ([b289a34](https://github.com/raslan/parallax/commit/b289a349a26ec0b70d6a0448c981e436ac95c062))
* **observatory:** add the scanner and scan job ([e2c20bd](https://github.com/raslan/parallax/commit/e2c20bdd76a5255f254a497a477ad24e1b9d523d))
* **observatory:** add the search modal ([7746194](https://github.com/raslan/parallax/commit/7746194898630b36698f616fe357e246f58dcb10))
* **observatory:** add the shell and routes ([c9fdcd4](https://github.com/raslan/parallax/commit/c9fdcd4ee92cae042feeea4364dc331cfaa50e6a))
* **observatory:** add the unified viewer ([e33de67](https://github.com/raslan/parallax/commit/e33de6726aabb80e3f9814f29066109d4ce64343))
* **observatory:** add types and the fixture api seam ([49af47b](https://github.com/raslan/parallax/commit/49af47b2bc56e0404b6ee5b620e01e0fb7a407fc))
* **observatory:** add waveform peaks ([fd11f35](https://github.com/raslan/parallax/commit/fd11f35f680a669fe8ed94b5398fe9eeab900456))
* **observatory:** connect the UI to the api ([ba613e1](https://github.com/raslan/parallax/commit/ba613e15342850f41b72390135ce5d364ba6e48a))
* **observatory:** folder cards follow the tile size ([466a7ad](https://github.com/raslan/parallax/commit/466a7adae376fa413f5964195b414129afc07370))
* **observatory:** land on every file with the folder page beside it ([679f1ca](https://github.com/raslan/parallax/commit/679f1ca80f879792be7ad493a8a0b04468d77a38))
* **observatory:** let arrows drive audio without focusing the waveform ([cb6af37](https://github.com/raslan/parallax/commit/cb6af3797abd51e2db34b36d8bd7b47a313528e6))
* **observatory:** library switcher and settings page ([e237312](https://github.com/raslan/parallax/commit/e23731224532e50836c97bbf861c80ab1e1f355f))
* **observatory:** map the folders route to its docs page ([f22391f](https://github.com/raslan/parallax/commit/f22391fa4392734bb1c1c0a8a37e677d59fc4115))
* **observatory:** pair Live Photos with their clips ([60f6819](https://github.com/raslan/parallax/commit/60f6819b2abfb403f3d8038f569149dff3b0ef47))
* **observatory:** pause at the audio boundary before stepping ([3e47099](https://github.com/raslan/parallax/commit/3e470999c55b798c6fab66f6e88ee8270d527fec))
* **observatory:** play Live Photos in the viewer ([1fc8d70](https://github.com/raslan/parallax/commit/1fc8d704a031f487d6e4f2c20f5fedd0eb616b96))
* **observatory:** play videos with the subtitles beside them ([266ea5c](https://github.com/raslan/parallax/commit/266ea5caf8215ebc68a1e2c1561330db8c668413))
* **observatory:** quick filter, audio filters, sort parity ([60010f0](https://github.com/raslan/parallax/commit/60010f074a831fab03e8e0e40626c99f16691617))
* **observatory:** read every file of a library on the client ([6bb3b86](https://github.com/raslan/parallax/commit/6bb3b8600fefc73ddccb2a9458d309e19be616ed))
* **observatory:** refresh a library's file data in place ([7a4f2f7](https://github.com/raslan/parallax/commit/7a4f2f793648b63bacc5af53fe9e455b00475d9f))
* **observatory:** remember the sort on this device ([360f845](https://github.com/raslan/parallax/commit/360f845538ef652a17a6881580413675502858ec))
* **observatory:** remove, restore and manage libraries ([8df6dba](https://github.com/raslan/parallax/commit/8df6dba5e22670c54ac8f04375dab962fb67e408))
* **observatory:** scope the catalogue and user data by root ([63b8f79](https://github.com/raslan/parallax/commit/63b8f79c1769a0a993d9154a30d4023fb0d3c4ef))
* **observatory:** serve files, thumbnails and streams ([c7d8586](https://github.com/raslan/parallax/commit/c7d858688a78817a152ff8f27c4a24b4efd0b95b))
* **observatory:** show the newest file as a folder thumbnail ([07f29f3](https://github.com/raslan/parallax/commit/07f29f32a236ecd58788d2d5ecd2293e877799f9))
* **observatory:** show the waveform only on the playing row ([ac2932d](https://github.com/raslan/parallax/commit/ac2932d63542e3f1edfa5e699e2764576e45a159))
* **observatory:** sort and filter by content date, added and modified ([80f428d](https://github.com/raslan/parallax/commit/80f428d41b5e64403bb08c6a7933045069b95f87))
* **observatory:** sort and kind filter now cover folders ([bb94fb5](https://github.com/raslan/parallax/commit/bb94fb57df10f28fa54020b2296c4a23cf853cc8))
* **observatory:** sort by duration, bitrate and date added ([7e5c1c8](https://github.com/raslan/parallax/commit/7e5c1c8e58fcee041f8da0a3998c602e91c85642))
* **observatory:** sort folders A to Z and add favorites folder view ([ae7a671](https://github.com/raslan/parallax/commit/ae7a671bc443adff47221f8201f8f1950bb31231))
* **observatory:** step to the next file from the video boundary ([7ab7a78](https://github.com/raslan/parallax/commit/7ab7a7885192e59c3d64b2a2441cf295ca8aa025))
* **observatory:** thread an optional root through the api seam ([6e02151](https://github.com/raslan/parallax/commit/6e021516aa5220ab17052110bca7f0c94d6e2b71))
* **observatory:** tile size control for the Library grid ([b16e101](https://github.com/raslan/parallax/commit/b16e101c47931bfbfa1269c0d2d0d42e640e5f2c))
* **observatory:** tint folder glow with the cover colour ([99a1cfe](https://github.com/raslan/parallax/commit/99a1cfe5a9a0a411e2c0e8e959caf3c41ecc5392))
* **observatory:** wrap folders in a grid and label thumbnails ([6029882](https://github.com/raslan/parallax/commit/60298829d29da7bd77dc1ac2ab9594a8726ebc2f))
* **scan:** record container, audio and subtitle tracks per video ([dc568dd](https://github.com/raslan/parallax/commit/dc568dd327e49777ffca56365bba438b9fd8db58))
* **splice:** order by content date, added or modified ([4dd9e86](https://github.com/raslan/parallax/commit/4dd9e86708f4e76cb81ff130d57bbc2dee948e2a))
* **toolbox:** mark GPU encode failures and keep the failed files ([01b6268](https://github.com/raslan/parallax/commit/01b626850c430c16b63453bd6914efaf59dd4fe3))
* **ui:** add a shared retry-on-CPU button ([e34348d](https://github.com/raslan/parallax/commit/e34348dbcb063701c368e09197ccca0b13028e73))
* **ui:** offer retry on CPU from compress, toolbox and splice ([3d91a3d](https://github.com/raslan/parallax/commit/3d91a3dbb8048b2c4649d899fbb4cf455057b973))
* **upscale:** upscale HEIC, HEIF and AVIF images into JPEG ([8f114ff](https://github.com/raslan/parallax/commit/8f114ffd5824b8fb912cbecedcbafd8949fe4d66))
* **upscale:** warn when selected images will be saved as JPEG ([6c1aa50](https://github.com/raslan/parallax/commit/6c1aa502f5b2ca665b96f6c9cce5c8591440d681))


### Bug Fixes

* **audio-scan:** read every date tag form and ignore junk dates ([4454ac8](https://github.com/raslan/parallax/commit/4454ac866994cfec6b98ab49bb74ec4ad07b5763))
* **compress:** drop the old size statistics from re-encoded streams ([e8bb403](https://github.com/raslan/parallax/commit/e8bb403beae6407e2793f519651a9ee26bf11345))
* **compress:** keep every stream, chapter and tag the user left alone ([ddb39d7](https://github.com/raslan/parallax/commit/ddb39d776514a386f94fafceb58abc89b3b7d2c2))
* **downloads:** stop same-title downloads sharing files ([bf2cd81](https://github.com/raslan/parallax/commit/bf2cd810c982144d8e0b96e5d593695d3087d4aa))
* **duplicates:** prune stale audio fingerprint cache files ([e987ad5](https://github.com/raslan/parallax/commit/e987ad598f35bef0f08df2471b67b0e094732bda))
* **files:** sort the folder view by content and modified dates ([aee4e93](https://github.com/raslan/parallax/commit/aee4e93f32624dba7d331d2510d192ce58f56fab))
* **galleries:** close the directory picker on a context switch ([47e95a1](https://github.com/raslan/parallax/commit/47e95a16ac2e6ce98671bfd9f37a62f51c153322))
* **galleries:** keep a list's directory picker on its list ([025c950](https://github.com/raslan/parallax/commit/025c950a004524951486f0f848905ab2c8d59c5d))
* **identify:** keep season zero instead of coercing it to one ([2de272b](https://github.com/raslan/parallax/commit/2de272bfbc85891d03b90c9b083b0dc63936191a))
* **identify:** stop subs adoption overwriting or misreading a subtitle ([9e4a5d8](https://github.com/raslan/parallax/commit/9e4a5d8375de26707fd15b43e4508c238097025a))
* **image-scan:** keep a malformed IPTC block from failing a read ([875fce6](https://github.com/raslan/parallax/commit/875fce63bc59e607f22189fb169ad82e15a94124))
* **image-scan:** read EXIF, XMP, IPTC and PNG creation dates ([69ad7d7](https://github.com/raslan/parallax/commit/69ad7d74b170f4e260c7380b2b9ef814ec0041be))
* **images:** confirm remove motion until the live lookup is ready ([eac67c0](https://github.com/raslan/parallax/commit/eac67c05e5d5ebd0df7514c93c328e2d5c7811f8))
* **images:** credit clip bytes, verify output, report write errors ([5d881b6](https://github.com/raslan/parallax/commit/5d881b65d135597d648ee6fc6d614fb2a7d96a4b))
* **images:** describe the active Live Photo choice in the prompt ([75d4944](https://github.com/raslan/parallax/commit/75d4944aa4289b8dc08802e37c16fbc5b0511a4d))
* **images:** keep a jpeg's own extension when jpeg is chosen ([af5019e](https://github.com/raslan/parallax/commit/af5019e1c3b31929b8bf3af4ac059572b9fe0084))
* **images:** keep a Live Photo's siblings in one exiftool batch ([e8bf824](https://github.com/raslan/parallax/commit/e8bf82481e1d46a8bd9ad95e8489910422a4abda))
* **images:** keep bulk delete going when a thumbnail will not go ([6bab591](https://github.com/raslan/parallax/commit/6bab591c5b917bdcbd261d80d78a2fef0929d1c5))
* **images:** keep bulk image moves and deletes consistent on failure ([243612a](https://github.com/raslan/parallax/commit/243612a656e40ea16f38a6a99e5377d4e0bb45de))
* **images:** keep Compress usable after a failed Live Photo lookup ([c7c14e1](https://github.com/raslan/parallax/commit/c7c14e1859e43f4c0c5dc08f9765f0005a803037))
* **images:** keep Live Photo badges stable and warn before clips load ([a2938e2](https://github.com/raslan/parallax/commit/a2938e237eb721729928657aa756675380743caa))
* **images:** keep the compress batch record and name check atomic ([f63bc84](https://github.com/raslan/parallax/commit/f63bc84eee940adc292811485208d54eab5403f9))
* **images:** log a failed rollback and share the quarantine move ([587205a](https://github.com/raslan/parallax/commit/587205a8e536aad80e79a5d25f0e24d86eb60279))
* **images:** merge estimate sampling fix ([85dfb50](https://github.com/raslan/parallax/commit/85dfb50ee5117989ac951361319deb2a119e995e))
* **images:** only restore over the exact file Parallax recorded ([57585f7](https://github.com/raslan/parallax/commit/57585f76ec243ee5d0ea46f794d027bdad12a735))
* **images:** pair Live Photo clips only by exact groups and safe files ([c0a37f2](https://github.com/raslan/parallax/commit/c0a37f2420d33679405f13fbb8d6a12b35f9eefc))
* **images:** read Live Photo ids in chunks of 200 ([05ed4cb](https://github.com/raslan/parallax/commit/05ed4cbf543c111266383b4374e3e90b5e36248f))
* **images:** read the path before rollback and cover the clip routes ([78bdb29](https://github.com/raslan/parallax/commit/78bdb29554888d24861c29baea1523c7009d0902))
* **images:** refuse unknown compress formats, drop partial output ([a74ebae](https://github.com/raslan/parallax/commit/a74ebae33d86462cbe51717b5ea2558c554a675d))
* **images:** report clip delete and missing rows truthfully ([731ff50](https://github.com/raslan/parallax/commit/731ff50a53d6d44055f012ab354e1ac4d25fb5d4))
* **images:** sample every format group before filling any ([c5630ec](https://github.com/raslan/parallax/commit/c5630ec8bb6ec43e9d8499f548c2a8587142e385))
* **images:** say where compress keeps originals in the api text ([31c09c9](https://github.com/raslan/parallax/commit/31c09c99d96df10128811e637349706a460558a5))
* **images:** show a flat estimate as 0% instead of red +0% ([e93d533](https://github.com/raslan/parallax/commit/e93d53347b4d4ebabd3f88daca9d0c38b8563ec1))
* **images:** stat estimate candidates off the event loop ([b47f31d](https://github.com/raslan/parallax/commit/b47f31db593eaa83e1e0e727c1bb300fb1555d0e))
* **images:** swap a restored original back over its processed copy ([ed36922](https://github.com/raslan/parallax/commit/ed36922d185853ae0b5821177a4721cf64c96123))
* **images:** tie the Live Photo reason to its option, tighten tests ([7d466bb](https://github.com/raslan/parallax/commit/7d466bbeaea8cfd45e63c463f58ae5fccc96ae26))
* **images:** tighten HEIC viewer render and replace-name race ([6b8d8a0](https://github.com/raslan/parallax/commit/6b8d8a08f810dd91fc00645a284be3a98e31bb12))
* **observatory:** a rescan deletes files that vanished, not flags them ([f6cc092](https://github.com/raslan/parallax/commit/f6cc092f04d65c43ec9d7286995b41767b56d478))
* **observatory:** align audio rows and let the backdrop close the viewer ([e022864](https://github.com/raslan/parallax/commit/e022864f4ec1da9db9ff230c16438ab1c3355057))
* **observatory:** clear rows under a folder that lists empty ([f6fb11e](https://github.com/raslan/parallax/commit/f6fb11e0bfb3c0ef72d8cb60a8fb6bcae84d116e))
* **observatory:** clear stale dates on refresh, order first-scan rows ([1c7461d](https://github.com/raslan/parallax/commit/1c7461dac861885c97b9e61c54977c7ec1833fdc))
* **observatory:** close the viewer only from the backdrop ([df50674](https://github.com/raslan/parallax/commit/df50674b78a05b19ac06048525dd782941f5609e))
* **observatory:** dispose the audio context and quiet layout tests ([9c9a9b3](https://github.com/raslan/parallax/commit/9c9a9b32fe185c534944dacfe7add18ee960465a))
* **observatory:** fire onNearEnd once per page and clamp row widths ([9ef87fd](https://github.com/raslan/parallax/commit/9ef87fdc2c5d46e4fd8ede31e43d6f5ad2599d55))
* **observatory:** harden viewer gestures, keys and focus ([3e8e6a2](https://github.com/raslan/parallax/commit/3e8e6a21c740bfdfe6d50c08bfb73f71d6c30ac9))
* **observatory:** hide tab labels below lg so the header fits ([019555e](https://github.com/raslan/parallax/commit/019555e8aec8b6e900c49232b84f64d2e375b3ea))
* **observatory:** hide the empty message under folder cards ([89fe077](https://github.com/raslan/parallax/commit/89fe0773696469dc39fe6b9b1156f315799890fa))
* **observatory:** inset the card glow so the page cannot scroll ([dff957b](https://github.com/raslan/parallax/commit/dff957b83de484bc4c4b968be06bea41c885abd7))
* **observatory:** keep on-disk names and refuse a changed root ([7602341](https://github.com/raslan/parallax/commit/7602341e1177d0161f77cd5d38bc3d03facf4a3e))
* **observatory:** keep paired clips out of favorites ([6fc2ed1](https://github.com/raslan/parallax/commit/6fc2ed15f7c77b5fdfd46bcf39be269ddb09b6cd))
* **observatory:** keep photos inside the viewer stage ([9f30fb6](https://github.com/raslan/parallax/commit/9f30fb6c734325fc314dc96ba3dfca23d4cd7274))
* **observatory:** keep row focus when a track starts and reset scroll ([fe9697b](https://github.com/raslan/parallax/commit/fe9697b1ac9b5a301996b09cccc5f3e5a59e446f))
* **observatory:** keep scan routes off the loop and fold search keys ([f7e2ef8](https://github.com/raslan/parallax/commit/f7e2ef887dad53b72fd660fa462d848604b4789e))
* **observatory:** keep search filters reachable and focus audio results ([5c42068](https://github.com/raslan/parallax/commit/5c420685d6424fda9aa0973e1e697a3317eac84e))
* **observatory:** keep stars in step on the all-files page ([3cef4c2](https://github.com/raslan/parallax/commit/3cef4c274e96fef4d3ccf1b7597ba81dad6eba27))
* **observatory:** keep the audio list light and harden waveform seeking ([f88b9ce](https://github.com/raslan/parallax/commit/f88b9ce7387c9ccfbd1ba59918c6723b0e5e9171))
* **observatory:** keep the folder on screen while sorting ([297725c](https://github.com/raslan/parallax/commit/297725cf4b366b0325a931577b20721fa4e2087a))
* **observatory:** keep the folder tint behind the thumbnail ([778b271](https://github.com/raslan/parallax/commit/778b271551f5a136763e267e0c7abb059ed42ace))
* **observatory:** keep the playing row free of a focus border ([7968f71](https://github.com/raslan/parallax/commit/7968f7157319a7a651ec24f64837d73de18619ce))
* **observatory:** keep the top folder label consistent ([d0c69c3](https://github.com/raslan/parallax/commit/d0c69c339cdb986c07e64f474e70fab45d14dd86))
* **observatory:** keep waveforms cached across mutations ([af074a3](https://github.com/raslan/parallax/commit/af074a3329f0bf1a409e2660379d471a6ca42d7e))
* **observatory:** keep what an empty mount hides, drop gone folder names ([9e1956f](https://github.com/raslan/parallax/commit/9e1956f997ba768e65c8b3923b1396de2fb81f17))
* **observatory:** let a catalogue reset adopt the new root ([9667f67](https://github.com/raslan/parallax/commit/9667f67c695b47ecb112d086917ced097df61794))
* **observatory:** let the owner change the folder, keep confirm steady ([2c84780](https://github.com/raslan/parallax/commit/2c84780332591fe51c40803b68e22684f0fa34aa))
* **observatory:** make the audio boundary reachable and steady ([49374f8](https://github.com/raslan/parallax/commit/49374f809acdd88324d1fb5853d41096ab2a17c4))
* **observatory:** mark the picked cover and unclip the card glow ([2956fb3](https://github.com/raslan/parallax/commit/2956fb3a57bab5df7702d3839d282d9bc1cc61ed))
* **observatory:** move an old database aside instead of dropping it ([c3a3745](https://github.com/raslan/parallax/commit/c3a3745fa464d02c4aead6faba024f42473236d9))
* **observatory:** normalise keys and keep tests off the real data dir ([964c9c8](https://github.com/raslan/parallax/commit/964c9c82256b899073a096d0233dd9be39c168a9))
* **observatory:** one cover per folder, colour from the shown picture ([05ff87d](https://github.com/raslan/parallax/commit/05ff87d7ac51a02166d417e5fc74eeb751b4057b))
* **observatory:** paint the playhead when a row subscribes ([2968058](https://github.com/raslan/parallax/commit/2968058e6df2d0c446ca14efb830abfb355fb9a4))
* **observatory:** protect stars and subtrees the scan cannot inspect ([f74d44b](https://github.com/raslan/parallax/commit/f74d44ba8052fbb315971eb6d9412f673ad45602))
* **observatory:** queue one peaks job per folder ([ae9a843](https://github.com/raslan/parallax/commit/ae9a843dea36048addf6bae5ee86805b64e73060))
* **observatory:** refire onNearEnd on a same-length list swap ([6aaa285](https://github.com/raslan/parallax/commit/6aaa285e25b625d1956942321375cbb759301eef))
* **observatory:** reject malformed relative paths with a typed error ([4334795](https://github.com/raslan/parallax/commit/43347952b94b45a6488a5541d0ca8499d14417b5))
* **observatory:** rescans drop stars of gone files, review fixes batch ([2440c18](https://github.com/raslan/parallax/commit/2440c18201784327129205215ef0986ed389a2bd))
* **observatory:** reset and pin the current cover in the picker ([8b30c97](https://github.com/raslan/parallax/commit/8b30c97ecaaa3c01cd78444841b3b7e3f237ac6a))
* **observatory:** reset onNearEnd tracking when the list is replaced ([d6b09e9](https://github.com/raslan/parallax/commit/d6b09e9ea26f4b8f39e908b83382ead74e0efedb))
* **observatory:** review fixes for shared audio, trimming and focus trap ([384d12d](https://github.com/raslan/parallax/commit/384d12dda9b9a4a5c8a583741158da59d5979550))
* **observatory:** seek five seconds and drop the player focus ring ([a3b7d3b](https://github.com/raslan/parallax/commit/a3b7d3b67ce28bd58a2babb01b6999cb9f84d69e))
* **observatory:** size the dock padding from the measured dock ([28c9157](https://github.com/raslan/parallax/commit/28c9157b2fb2cef82f51887a4b86b9d7876cb928))
* **observatory:** size the pill switch to its options ([530aa8b](https://github.com/raslan/parallax/commit/530aa8bd37f2249caf22fa98daee8daca480113a))
* **observatory:** steady the all-files grid between sorts ([b551637](https://github.com/raslan/parallax/commit/b55163730dfa1da6a61cfa8772bbfc00a0ac207a))
* **observatory:** stop the saved sort leaking between tests ([617dff7](https://github.com/raslan/parallax/commit/617dff7d92b7f88862b97c12cda5eef0588ceab3))
* **observatory:** tidy the all-files filtering and empty states ([07efe2d](https://github.com/raslan/parallax/commit/07efe2dcffdec8813c105dbdffdc3be6b32c06be))
* **observatory:** tidy the folders split ([82cccb3](https://github.com/raslan/parallax/commit/82cccb3c25a4a8503aef34930eb7e6ef34a9f297))
* **observatory:** tighten token test and fix comment typo ([f9a4bb7](https://github.com/raslan/parallax/commit/f9a4bb7d1aa77358e1b55fbf39ba01543e3e87a5))
* **observatory:** use the shared Slider for volume and boost ([e575499](https://github.com/raslan/parallax/commit/e575499e31e2c57113ed65dc6a23f8b7b88b6379))
* **observatory:** window the cover picker and relabel reset ([bfa68be](https://github.com/raslan/parallax/commit/bfa68be1b9272283fb1e18514557c74207ad91e1))
* **organize:** keep HEIC, HEIF and AVIF tags read-only ([d610361](https://github.com/raslan/parallax/commit/d610361243b5dd2afca01f891e91624b66b31614))
* **organize:** preview HEIC and HEIF as JPEG in the browser ([b6bdeec](https://github.com/raslan/parallax/commit/b6bdeec6744014e779f3c77ffe2f5a8210d1212a))
* **player:** videos fill the screen in fullscreen, Live Photos fit ([070b0dc](https://github.com/raslan/parallax/commit/070b0dc66152931ea3f96d19258d686405144fd8))
* **queue:** apply concurrent jobs setting without a restart ([5b563c6](https://github.com/raslan/parallax/commit/5b563c6cbfde4ff6918ecd15e4079956a7f60b99))
* **queue:** apply concurrent jobs setting without a restart ([afa2911](https://github.com/raslan/parallax/commit/afa29114d9f9fa8a7abc02afa0ff6d3445c501e7))
* **release:** pin release-please baseline to 4.2.1 ([a334e1c](https://github.com/raslan/parallax/commit/a334e1c6817519265417452a65305a9be21a943b))
* **release:** read release-please config so the baseline pin applies ([75982c5](https://github.com/raslan/parallax/commit/75982c569a2d35a8c82da74208697e7fe5704e23))
* **retry-cpu:** mark launch failures and reject corrupt settings ([21f753a](https://github.com/raslan/parallax/commit/21f753a4472b236a5421541fec9e48c6023a8d44))
* **scanner:** read every container date tag and ignore junk dates ([fb49635](https://github.com/raslan/parallax/commit/fb49635f6df1959a8284b20edca5d82940388965))
* **scan:** request container tags the way ffprobe returns them ([d1cecda](https://github.com/raslan/parallax/commit/d1cecdadb9369443a4e3b3df2598fb882f23d376))
* **scan:** skip _quarantine in video and audio scans and the watcher ([9fb1f4c](https://github.com/raslan/parallax/commit/9fb1f4c5d4aeca16567284c353bd6706448d1eb8))
* **site:** tighten themed shot coverage and usage ([d896f22](https://github.com/raslan/parallax/commit/d896f22f4239fb9044ecd819c02071b9e8b7c399))
* **stream:** prepare files whose container the browser cannot play ([2d1048f](https://github.com/raslan/parallax/commit/2d1048f8dadfdc6a83685fb7f90dbf0207b59bd8))
* **ui:** name the compared date, confirm Refresh data, label its job ([7aa1afc](https://github.com/raslan/parallax/commit/7aa1afc757737712376c2e0d7e5b21d3b1d4b766))
* **upscale:** clearer HEIC overwrite wording and sturdier tests ([45d7eca](https://github.com/raslan/parallax/commit/45d7ecab01a7a7453bb902a6af7d42aaa9596f2a))
* **upscale:** explain JPEG transparency and HEIC overwrite in the UI ([86b672c](https://github.com/raslan/parallax/commit/86b672c4829f6b171a1899fcfd2842ddf03dd451))
* use primary styling for repeat button also when hovered ([f507add](https://github.com/raslan/parallax/commit/f507add223a9447f7ce5bd006be1a219d5f1349b))


### Refactor

* **db:** extract sqlite engine factory ([0861fab](https://github.com/raslan/parallax/commit/0861fab5e875ccb8b73159be969e7ad419cf9fc9))
* **encoder:** expose the target codec for a source codec ([4918cbe](https://github.com/raslan/parallax/commit/4918cbeaac5e4346a6c0dd06507d93b33d55906c))
* **galleries:** use the content-type scope for base dir ([b261d75](https://github.com/raslan/parallax/commit/b261d755c80261091bf5a1bd612df3d38c841480))
* **images:** rename converted-input set, test estimate edge cases ([51da683](https://github.com/raslan/parallax/commit/51da683080acec229d0a2536083f047d02c500ad))
* **images:** rename the converted-input alias, test plan edges ([e07f0bb](https://github.com/raslan/parallax/commit/e07f0bb4b033e4231cc74ecdbcfeb5dd4c5d4671))
* **images:** share LiveBadge and chunk live lookups by id range ([cd2d417](https://github.com/raslan/parallax/commit/cd2d417d1747d09360170f856d0c99bec9bbdb4e))
* **images:** share the exiftool runner between tags and Live Photos ([deab0b5](https://github.com/raslan/parallax/commit/deab0b57972ad01513e4029a9b2b974d0bf22c64))
* **images:** share the id lookup and describe the clip schemas ([7008bb1](https://github.com/raslan/parallax/commit/7008bb1514b34a6bba6813b8fc302afe24e7e6a5))
* **images:** share the replace-original swap with a clip option ([53c353b](https://github.com/raslan/parallax/commit/53c353ba333f8badb5f8b4940f1877d3264ba43f))
* **observatory:** share cache trimming and audio serving ([14a21fa](https://github.com/raslan/parallax/commit/14a21faf887d18b4c97ca458750acaf68e174bb3))
* **observatory:** share scroll, tabs and focus code with Parallax ([fa23bdd](https://github.com/raslan/parallax/commit/fa23bdd3ca4da5378a8104c9c6b680115723e74e))
* **observatory:** split the folder page from the library landing ([e3d09d5](https://github.com/raslan/parallax/commit/e3d09d5c10557df2ae834ac575a63662614d8de5))
* **organize:** extract sandbox helpers to a neutral module ([1228e53](https://github.com/raslan/parallax/commit/1228e532e94966838543f972634e14bbd465be04))
* **splice:** move the GPU failure marker into a shared service ([7896f36](https://github.com/raslan/parallax/commit/7896f36acf2558d22d86dfd4ae6ca515371702f7))

## [4.2.1](https://github.com/raslan/parallax/compare/v4.2.0...v4.2.1) (2026-11-17)


### Bug Fixes

* **player:** start playback on the attached element, not with autoplay ([e7edb92](https://github.com/raslan/parallax/commit/e7edb92fe19bbb29fd1c4a1683d0745367ff8e6b))

## [4.2.0](https://github.com/raslan/parallax/compare/v4.1.0...v4.2.0) (2026-11-17)


### Features

* **hardware:** Hardware settings tab with NVIDIA package controls ([4646f8b](https://github.com/raslan/parallax/commit/4646f8bd40cd35e375e126c8d5d03d685b12306c))
* **hardware:** NVIDIA package, per-card job scheduling and API ([046ae7f](https://github.com/raslan/parallax/commit/046ae7fcdee54048ff68093b46ec9f92757b9776))
* **jobs:** add the subtitle search job type ([7c3e9f8](https://github.com/raslan/parallax/commit/7c3e9f82b72ae61ef01af22db0aa3489a47fc822))
* keep a replaced file's dates, mode and attributes ([f97a4a1](https://github.com/raslan/parallax/commit/f97a4a1b1ace64481de113a112e07e644f81941e))
* **organize:** add sandboxed tags endpoint ([9d71a2b](https://github.com/raslan/parallax/commit/9d71a2b247b9ef6df9614da5efe296b50f0bd883))
* **organize:** add tag helpers and column preference storage ([95edb2d](https://github.com/raslan/parallax/commit/95edb2d55c69040a437e0fc30e8bf6f9d96c9ae7))
* **organize:** add tag info panel following the selection ([763b629](https://github.com/raslan/parallax/commit/763b629fe17549383c22d69c539a8c76c5fcc7c0))
* **organize:** add tag plan and apply routes ([1fcb28d](https://github.com/raslan/parallax/commit/1fcb28da6fd81fd7e8f376e790579193fbd5aaa3))
* **organize:** add the tag edit planner ([85cf9a7](https://github.com/raslan/parallax/commit/85cf9a7731c1ba3365409b233bfdc5ae1c39cead))
* **organize:** apply tag edits with verify and safe replace ([b2a3ab5](https://github.com/raslan/parallax/commit/b2a3ab5d2312fb2b3e4f4423387215654f403ca8))
* **organize:** edit audio and mp4 tags with mutagen ([c80af36](https://github.com/raslan/parallax/commit/c80af36d3cea3f41f347e6c8171f263740be1851))
* **organize:** edit tags in the panel with a review step ([9a73b23](https://github.com/raslan/parallax/commit/9a73b23a65c36d3896ab8a5291cd4a44756834af))
* **organize:** filter and sort files by tag ([65da937](https://github.com/raslan/parallax/commit/65da9376582ead5a4b86e6ef7db67962fb79b1fd))
* **organize:** frame the page as working on a folder by hand ([cdb3faa](https://github.com/raslan/parallax/commit/cdb3faa6970e3b17dc7f50574135ab51e9ace959))
* **organize:** keep staged tag edits with the open folder ([55857b1](https://github.com/raslan/parallax/commit/55857b1103c522dacf40431fb13af8969322325e))
* **organize:** plan which tag writer a file gets ([cdb8831](https://github.com/raslan/parallax/commit/cdb8831af45ba8df3d07069742b413d8cb556b31))
* **organize:** read embedded tags for video, audio and images ([8a1ba64](https://github.com/raslan/parallax/commit/8a1ba643003fdb8587397019508dec6b447fafad))
* **organize:** rewrite tags of other video containers with ffmpeg ([b6d9584](https://github.com/raslan/parallax/commit/b6d9584a7e3e001a22b33fc2b3f1aa612a58eff2))
* **organize:** show chosen tags as list columns ([d77c1d3](https://github.com/raslan/parallax/commit/d77c1d3728b7426915c033a9e6213f4edd0eaf98))
* **organize:** stage, plan and apply tag edits from the page ([7700303](https://github.com/raslan/parallax/commit/7700303b6be8da7e6c362d5ced3663bbbb1b91b3))
* **organize:** stream tags per file with a shared batched hook ([9c8e291](https://github.com/raslan/parallax/commit/9c8e29190f6410306aa69b36d060fe2535106610))
* **organize:** write image tags with exiftool ([11b2a96](https://github.com/raslan/parallax/commit/11b2a96699a69c0636350cef3fb8a91c47c63b29))
* **organize:** write mkv and webm tags in place ([1dc2efd](https://github.com/raslan/parallax/commit/1dc2efdff1f7e75cabc06d16801bc2a7bcbb5209))
* **settings:** the auto-sync setting is gone ([11ea6ca](https://github.com/raslan/parallax/commit/11ea6ca2f0fd0f2b119a014bb318b2eae8753e94))
* **subtitles:** a Home view that opens on the folder ([2d60b28](https://github.com/raslan/parallax/commit/2d60b28bc5e433a7d6d2fee731e1da4c14feebc1))
* **subtitles:** add the subtitle search route ([41866f8](https://github.com/raslan/parallax/commit/41866f873f0e123e1c3d990b3de2e34577e596aa))
* **subtitles:** cache downloaded candidates for preview and run ([9c8af7c](https://github.com/raslan/parallax/commit/9c8af7c66640bd66acfa2b3f9f7f19693b0b37f9))
* **subtitles:** carry a chosen title through search, paste, TMDB year ([2b536a0](https://github.com/raslan/parallax/commit/2b536a059cc441b3734341116b99daf51c88ff92))
* **subtitles:** check subtitle lengths against the video's runtime ([dcc0b00](https://github.com/raslan/parallax/commit/dcc0b00e8419e572fc83bb9f307679862c5c2079))
* **subtitles:** choose automatic save and see what is left ([f25f249](https://github.com/raslan/parallax/commit/f25f2494b1375d9dc1e1e6039c7487ceae2ff67f))
* **subtitles:** choose the file to translate, no automatic translation ([3f0be87](https://github.com/raslan/parallax/commit/3f0be872d00b7a16ed57b14978f063fc00c167b9))
* **subtitles:** classify releases and pick a season pack's file ([33c96c7](https://github.com/raslan/parallax/commit/33c96c7e019dab1a9fa080814f3ab31f537c631e))
* **subtitles:** client methods and types for the new page ([31cefb3](https://github.com/raslan/parallax/commit/31cefb38eabd907b4ff0b9d1d4f7048d57809601))
* **subtitles:** compare a candidate by playing it and clicking a line ([5e6b7de](https://github.com/raslan/parallax/commit/5e6b7de7693f1aa7d67a7c7f6af1dcff8666835b))
* **subtitles:** generate a subtitle from audio with Whisper ([ee07a01](https://github.com/raslan/parallax/commit/ee07a01dfd8f4f754b8fb4e500b88e3528b2eff3))
* **subtitles:** generate action and speech model settings ([578cc20](https://github.com/raslan/parallax/commit/578cc20b833a092fb8c1af208f1844a3328f6232))
* **subtitles:** keep .original on sync, drop automatic sync ([a99ce41](https://github.com/raslan/parallax/commit/a99ce414f5d6c64bc3c042300afe1d6d300367b2))
* **subtitles:** language pack manager and translate action ([cb1dc7e](https://github.com/raslan/parallax/commit/cb1dc7e0536624530daae524bf82502e873ade9b))
* **subtitles:** list running subtitle work by folder ([07796ca](https://github.com/raslan/parallax/commit/07796cab3afd7a66c69eaa1d51bf4ffbab17f354))
* **subtitles:** machine-made and hearing-impaired subtitle tags ([6b31b40](https://github.com/raslan/parallax/commit/6b31b403782bc26f1ebfef98ae2d49ad96cb6c60))
* **subtitles:** manage every subtitle file of a video, with rename ([f99416a](https://github.com/raslan/parallax/commit/f99416ace70c51ef9eb37a49ae75b47eb50d77cc))
* **subtitles:** manage subtitles found beside no video ([2aa8aba](https://github.com/raslan/parallax/commit/2aa8aba3cf01e411445b4a83ba6d1c429244c661))
* **subtitles:** mark machine-made files .machine, not .mt (Maltese) ([9e6d856](https://github.com/raslan/parallax/commit/9e6d856c29deebd47a65e97e24c17bd055804a44))
* **subtitles:** name machine-made files .generated and .translated ([ceae175](https://github.com/raslan/parallax/commit/ceae175ed640183661b9c5997870d2c411ab3ecd))
* **subtitles:** one provider interface and a YTS title search ([6df7228](https://github.com/raslan/parallax/commit/6df7228b8c41f57b85f5562f9521807bda7dd3c6))
* **subtitles:** pick the speech model in Settings, like NudeNet ([ba68653](https://github.com/raslan/parallax/commit/ba6865315096c7ae844a301a38c2c177bea135fe))
* **subtitles:** plan-then-run download job with per-file results ([2900b29](https://github.com/raslan/parallax/commit/2900b2936f19059f3569f0eca974ff3f480540f1))
* **subtitles:** preview a candidate without saving it ([0b32f5a](https://github.com/raslan/parallax/commit/0b32f5a95bfdc0ae0f85732400ce6035d719663c))
* **subtitles:** preview a subtitle the video already has ([5d1997d](https://github.com/raslan/parallax/commit/5d1997d05c9be2c2cc38d5bd889558685cd7d70b))
* **subtitles:** rank exact-episode releases above season packs ([f011edd](https://github.com/raslan/parallax/commit/f011edd892381a2bb0af5a96582eb8b9993ad49e))
* **subtitles:** remove subtitles in bulk by language and kind ([f7847bc](https://github.com/raslan/parallax/commit/f7847bc6afe35cf36805f9da5c54919f3605500c))
* **subtitles:** remove subtitles in bulk from the dock ([25dacf6](https://github.com/raslan/parallax/commit/25dacf6f05f8d8855e4899dc416e79bfcd7f5009))
* **subtitles:** rename, make main, delete and tidy subtitle files ([0941be3](https://github.com/raslan/parallax/commit/0941be3f6bd339cc11965c2974fd1b43c557de7f))
* **subtitles:** run the search and length checks as a server job ([2a159a7](https://github.com/raslan/parallax/commit/2a159a76cc5ac5bf7dba481cbd971601c14e58a2))
* **subtitles:** save the sure matches inside the search job ([b663478](https://github.com/raslan/parallax/commit/b6634782f645c3c8f924f554e4444fa4381a8890))
* **subtitles:** search a pasted subf2m page directly ([fe6bbfc](https://github.com/raslan/parallax/commit/fe6bbfc08e99155fae75fcda3fb5eb14c06fe9c4))
* **subtitles:** season filter, select all and none, running folders ([f9ba9be](https://github.com/raslan/parallax/commit/f9ba9bef6058a35416e81175856efc9f6aae55e1))
* **subtitles:** sync many videos in one job ([2d46abc](https://github.com/raslan/parallax/commit/2d46abcc729b41e4ad27c389689fcf64f4864d0d))
* **subtitles:** tag season packs and send the episode with a pick ([3f45e0b](https://github.com/raslan/parallax/commit/3f45e0bfd56b12b37bcaa5ff43e49209d610412a))
* **subtitles:** the page follows the server's search job ([58600b1](https://github.com/raslan/parallax/commit/58600b16d2470f2b30f9676315b804bb7f521f53))
* **subtitles:** titles, plan and run for finding subtitles ([424bd85](https://github.com/raslan/parallax/commit/424bd850c348e501078140876de98c5edd7d0f45))
* **translate:** add seven more translation language packs ([bad4166](https://github.com/raslan/parallax/commit/bad41667c02290b17315eb2815df378e9d8bb223))
* **translate:** keep music markers, fold unknown characters, HI option ([a424fd4](https://github.com/raslan/parallax/commit/a424fd4b7f27cfca060d12937f811bb6539b67e4))
* **translate:** offline translation engine, language packs and job ([9e40988](https://github.com/raslan/parallax/commit/9e409885a1a1ce3dc5c8b05a0a8c751b6af27ad9))
* **upscale:** give the keep-both copy the original's dates and mode ([cd04639](https://github.com/raslan/parallax/commit/cd04639bfad55dce7fd7dd2d44906cb587fff043))


### Bug Fixes

* **hardware:** review fixes for the NVIDIA package and item runner ([83a01ff](https://github.com/raslan/parallax/commit/83a01ffae5c4b0f4cddb0ae651c11e221204a3b1))
* **organize:** batch image reads, tighten tag filters and redact ([8cc5386](https://github.com/raslan/parallax/commit/8cc53861793afd33f757773493d465a55748e631))
* **organize:** drop a file's edit lock once nothing uses it ([5bca4f4](https://github.com/raslan/parallax/commit/5bca4f4fea82761a0893dc5242de1cca34d1e619))
* **organize:** guard image tag names, temp sweeps and replaced files ([a14beb1](https://github.com/raslan/parallax/commit/a14beb1e35bebdf3aba18bd1106ab01585997286))
* **organize:** keep stale guards and staged edits, handle failures ([67845c6](https://github.com/raslan/parallax/commit/67845c6894de6ad450c4ce04f53c55fabc4e4a07))
* **organize:** let tag columns share the row with the file name ([77cad78](https://github.com/raslan/parallax/commit/77cad78a48867356e79409e4232a07c1cfdc631a))
* **organize:** read opus tags, scope panel reads, default to no columns ([3a60571](https://github.com/raslan/parallax/commit/3a605715e978e87e3d0ee1b133e671c18f4f6c80))
* **organize:** wait out a running scan instead of showing a 409 ([44725f9](https://github.com/raslan/parallax/commit/44725f98acb56a924e6e2ccfd53bddfa049fc704))
* **player:** release the media element when the player unmounts ([c93d65d](https://github.com/raslan/parallax/commit/c93d65d3eb6a70f21c2c5eb2103c93806e63c689))
* **speech:** review fixes for kinds, ffmpeg stderr and polling ([78add86](https://github.com/raslan/parallax/commit/78add86bfdaa9530f4941a43fd515a31d3ac96df))
* **splice:** keep chapter titles when dropping inherited tags ([97ef1e0](https://github.com/raslan/parallax/commit/97ef1e0f85583441c22feb94dd8e102de3ab1727))
* **splice:** merged file carries no tags or chapters from its sources ([a153576](https://github.com/raslan/parallax/commit/a153576f6c85c924527a6e0cedcc4728834ee46e))
* **subtitles:** accept a pasted subf2m language page ([2d39341](https://github.com/raslan/parallax/commit/2d393419fc9846f592f3d86dcc582026f1114db3))
* **subtitles:** bound every source wait and name network failures ([7c79350](https://github.com/raslan/parallax/commit/7c79350f412b2384b30266c95959a4c3c90e11c6))
* **subtitles:** bound the TMDB lookups behind needs_choice ([db6dcb1](https://github.com/raslan/parallax/commit/db6dcb1060ce10e7d8611893823c74e047095763))
* **subtitles:** clearer wording and layout polish from the demo walk ([91db6f6](https://github.com/raslan/parallax/commit/91db6f6e0c7fc36990c8ea0b0e3afa6b2afe173c))
* **subtitles:** close the deferred minors of the search job ([85e9429](https://github.com/raslan/parallax/commit/85e9429d633fc76e9f7169b4e8f34f77978dc20c))
* **subtitles:** close the review findings on the search job ([f9a4982](https://github.com/raslan/parallax/commit/f9a4982285d547659af81d6c34b051e1251ea0e7))
* **subtitles:** Compare layout, unconfirmed shows, stale activity row ([ddc8f4e](https://github.com/raslan/parallax/commit/ddc8f4e3ae66d890fa27998c84f41a141f0eb16c))
* **subtitles:** find shows the plain title search misses ([7a51081](https://github.com/raslan/parallax/commit/7a5108169f3db40bca765f9560ceb6425f12868d))
* **subtitles:** keep Compare verdicts in reach, report search failures ([260e9ad](https://github.com/raslan/parallax/commit/260e9ad4e4d4b8f54a0e5b5151d121a9269c060d))
* **subtitles:** keep one release name per subf2m row ([9354dc2](https://github.com/raslan/parallax/commit/9354dc2347ba96db1b90e3d8019059bffcf498ea))
* **subtitles:** keep raw bytes unless sure, never overwrite kept files ([2b1f830](https://github.com/raslan/parallax/commit/2b1f830b9c4f1791cc1b270785e9f8b946bca12f))
* **subtitles:** list a row's whole candidate list in Compare ([63bd321](https://github.com/raslan/parallax/commit/63bd321addef02e3768afd7ecfbb749f87d5040b))
* **subtitles:** log each subtitle in a many-video sync job ([8abd412](https://github.com/raslan/parallax/commit/8abd412ca80257dffa92d0cdaa70739ed2a647de))
* **subtitles:** never refuse translate or generate for an existing sub ([05a8b1d](https://github.com/raslan/parallax/commit/05a8b1d7a6d22b1d007666320709ab0afd9a9c6b))
* **subtitles:** one sync job, honest loading states ([b5e32c2](https://github.com/raslan/parallax/commit/b5e32c234d6a5297853aa23712f6c2250bd7dc54))
* **subtitles:** refuse a missing video before listing its subtitles ([37d9db9](https://github.com/raslan/parallax/commit/37d9db9bce596efbfcc7f91967b1e8d2682d0d74))
* **subtitles:** reset Compare per row, stop dead polling, small polish ([94959c7](https://github.com/raslan/parallax/commit/94959c74d88fa13fda7384e3c91c5a9305812d8c))
* **subtitles:** restrict download ids to the provider site, cap archives ([d8610a6](https://github.com/raslan/parallax/commit/d8610a6b591fe4c01a77cc2ea79a893c73b15867))
* **subtitles:** settle length checks before approving, snapshot options ([0511506](https://github.com/raslan/parallax/commit/05115062839f1b08ca354f5567f45c45886a48aa))
* **subtitles:** take the right episode's file out of a season pack ([479f1c1](https://github.com/raslan/parallax/commit/479f1c1d689799b76cc4f8ec5e08b4e6f89f98c7))
* **subtitles:** tell an empty provider page from a changed layout ([1c73f09](https://github.com/raslan/parallax/commit/1c73f09812005776ca3f707b3db1bde8b4e7a239))
* **subtitles:** treat machine-made subtitles like any other file ([ba61d54](https://github.com/raslan/parallax/commit/ba61d5425544588b4685bccbdc4f3a22960c7157))
* **subtitles:** unescape HTML entities in release names ([aadf4a4](https://github.com/raslan/parallax/commit/aadf4a4643148e8be9a8cd508d3db9e274512bc1))
* **subtitles:** unmatched file actions, manage follows selection ([68600c9](https://github.com/raslan/parallax/commit/68600c95b3b0ab7534455d2d75e6f40af9c0d77a))
* **subtitles:** validate the video path and share the scan's tree walk ([df5d4d8](https://github.com/raslan/parallax/commit/df5d4d80d10aa680fac6c9f7b357145834440147))
* **subtitles:** validate videos first, keep locks short, tidy edge cases ([fb1d8be](https://github.com/raslan/parallax/commit/fb1d8bee117700e6aefa8baf0f10fe297680f029))
* **translate:** a job cancelled while queued never starts ([46ccbbe](https://github.com/raslan/parallax/commit/46ccbbe4aac8b611530651ee4766ddc229944fcf))
* **translate:** kill cancelled worker, harden parsing and checks ([03ea8bb](https://github.com/raslan/parallax/commit/03ea8bb5d21f7e6811a0d79675b82fb820a5298f))


### Performance Improvements

* **subtitles:** cache subf2m pages so a show's searches share them ([60ba402](https://github.com/raslan/parallax/commit/60ba402781e30e2ad155b9931e269f2a5f9d49f1))

## [4.1.0](https://github.com/raslan/parallax/compare/v4.0.2...v4.1.0) (2026-11-10)


### Features

* add query builder filters to merge tab on splice ([8207b4b](https://github.com/raslan/parallax/commit/8207b4b0fffe5f547b1725f9a57ee6bfd780203a))
* **auth:** add reset-password command ([1539544](https://github.com/raslan/parallax/commit/1539544ed0e227945c0a38d30e69994969f8d534))
* **auth:** add user and session models with scrypt service ([f2d9e29](https://github.com/raslan/parallax/commit/f2d9e296d2233fe9e46629c4df5325fec3ed5470))
* **auth:** add user menu and account settings card ([0fc86ef](https://github.com/raslan/parallax/commit/0fc86ef592c276ec80e3d086ec4cd95c06b242b6))
* **auth:** gate the app behind a themed login and setup page ([7c3f962](https://github.com/raslan/parallax/commit/7c3f9622ded4deaec076c85db834febbdcd00621))
* **auth:** link to the account card, current password first ([39ed7c8](https://github.com/raslan/parallax/commit/39ed7c86b30f3bf7ea81a2221f1bd06d91c57b88))
* **auth:** protect every endpoint behind a session cookie ([f3a5101](https://github.com/raslan/parallax/commit/f3a5101ad0f585c7982945e00c0c599643340853))
* **duplicates:** pick the keeper by quality and keep hand-made ticks ([4967e62](https://github.com/raslan/parallax/commit/4967e62a042f8ca79daf4e3d7e28e63da82fc7bb))
* **duplicates:** replace audio fingerprint with shared audio matching ([323dd0e](https://github.com/raslan/parallax/commit/323dd0ef0aacad4720f0f75fc848ad383193e5f2))


### Bug Fixes

* **auth:** end a live stream when its session is revoked ([58d35cd](https://github.com/raslan/parallax/commit/58d35cdb98aad5434b217343356518562c495e51))
* **auth:** explain the Host header requirement behind a reverse proxy ([89a5e1d](https://github.com/raslan/parallax/commit/89a5e1dc7f9b869f4650b45b0bbe29765cc4251e))
* **auth:** judge cross-site posts by Sec-Fetch-Site, not Host ([3666212](https://github.com/raslan/parallax/commit/36662121aafd8f2b1c80bdcee0143ca431f128ee))
* **auth:** loosen the login throttle and move the error below the button ([9e94e37](https://github.com/raslan/parallax/commit/9e94e377d23a9eed42b5267696a2bbbabd90f9df))
* **auth:** refuse non-JSON cross-page posts, tidy review findings ([6baaa92](https://github.com/raslan/parallax/commit/6baaa92c0014b1dab0d2c2439ab8a126ca054e60))
* **auth:** slide the cookie and throttle password checks ([2eb5be5](https://github.com/raslan/parallax/commit/2eb5be53a07fed1b5775c59da3c7dc3b528605d3))
* **libraries:** no overlaps, no backup overwrites, per-kind job cancel ([7ee24ce](https://github.com/raslan/parallax/commit/7ee24cee7c42f372378940f2bea443f37105a3cb))
* **originals:** reject .. paths and match restore rows exactly ([8cf46cd](https://github.com/raslan/parallax/commit/8cf46cddd353a27b0c0d4e3a10c15ad92e5e3a03))
* **scanner:** fail a scan of a missing folder, fix image reset and fps ([e26adf6](https://github.com/raslan/parallax/commit/e26adf682f698718f7cfa1338af3be70a607a6e0))
* **watcher:** skip libraries with a missing folder, isolate bad files ([da9d238](https://github.com/raslan/parallax/commit/da9d23823693056eec31c0bc4d2236cf9f236fb6))

## [4.0.2](https://github.com/raslan/parallax/compare/v4.0.1...v4.0.2) (2026-11-06)


### Bug Fixes

* **docker:** ship nvidia vulkan icd manifest for upscale ([5df2beb](https://github.com/raslan/parallax/commit/5df2beb37243ac3aea323f75cf1a6ce4c270fb3e))

## [4.0.1](https://github.com/raslan/parallax/compare/v4.0.0...v4.0.1) (2026-11-06)


### Bug Fixes

* **site:** let Vercel find the static export output on its own ([92a788a](https://github.com/raslan/parallax/commit/92a788a21e8b98c04f2f5ce3585bfd57dc4d9db4))

## [4.0.0](https://github.com/raslan/parallax/compare/v3.5.0...v4.0.0) (2026-11-06)


### ⚠ BREAKING CHANGES

* 4.0 with a new docs site, landing page and a refreshed app

### Features

* 4.0 with a new docs site, landing page and a refreshed app ([d2410e8](https://github.com/raslan/parallax/commit/d2410e89bf3285a5ceadf4c6fe8de396b8fbbc03))
* **app:** add a Learn more link to each page's hosted docs ([001f3d4](https://github.com/raslan/parallax/commit/001f3d4aa4a40e223a433664a3b0b0e7c0a04577))
* **app:** show the Documentation link beside each page title ([dc39a86](https://github.com/raslan/parallax/commit/dc39a86691e8b3005e6dc15f49f252701787b2f6))
* **content-review:** add a filename filter ([e8904df](https://github.com/raslan/parallax/commit/e8904df002dcbb90e023e2748fac3af092ea8eb3))
* **credits:** add an Inspired by group to the credits ([538fb66](https://github.com/raslan/parallax/commit/538fb663eb3850435d6dbff15e3280ef58073ecc))
* **credits:** let the site name two tools with a vague description ([92a3af6](https://github.com/raslan/parallax/commit/92a3af61e27c459b8ee46c108c882d742afbded8))
* **credits:** one credits file for Settings and the docs site ([b635eea](https://github.com/raslan/parallax/commit/b635eeaed05b4178ececeb0f11a0f85261b7ca9b))
* **nav:** add Galleries to the Tools sidebar section ([b3413fc](https://github.com/raslan/parallax/commit/b3413fcf30aebb6d294a65201a0d4fc94a3485ab))
* **organize:** replace Prune with Organize, add move and rename ([37c33b1](https://github.com/raslan/parallax/commit/37c33b158462db063bd6f0996ca848c808ad5597))
* **settings:** add credits tab ([fecda27](https://github.com/raslan/parallax/commit/fecda278a4d77413d162c3dce6d7965373e1e9a6))
* **site:** add a Galleries docs page under Tools ([60a8d5c](https://github.com/raslan/parallax/commit/60a8d5c097603b871b3a98983706b1264a73bdd3))
* **site:** add a hidden landing prototype at /lab ([205a0fc](https://github.com/raslan/parallax/commit/205a0fc0d1d9b15a6ad3f87cd9da86671a2b434d))
* **site:** add an axe accessibility audit and fix what it found ([8bd3798](https://github.com/raslan/parallax/commit/8bd37984b64cad2172187c16c8a142bfa39f8de8))
* **site:** add coverage and forbidden-terms checks ([b53ab24](https://github.com/raslan/parallax/commit/b53ab246fbd1de883ed194f86f63583198cc5056))
* **site:** add robots.txt and show two tools on Acknowledgements ([dede8fa](https://github.com/raslan/parallax/commit/dede8fab85cb3f8c41932960bf511d175ef474df))
* **site:** add SEO metadata, preview image, sitemap and Vercel config ([038113e](https://github.com/raslan/parallax/commit/038113ec76fdd6e055beee2046f96044b404c9fc))
* **site:** add the Acknowledgements page from the shared credits file ([350f6c1](https://github.com/raslan/parallax/commit/350f6c19c1b9e67639973bc7435c3f7d0f3d0e64))
* **site:** add the app logo next to the name ([aefa871](https://github.com/raslan/parallax/commit/aefa87156b56bf6fdab3a2cbe34f54300a0ad3ef))
* **site:** add the five landing beat clips and wire them in ([9d70546](https://github.com/raslan/parallax/commit/9d7054678b479d1a0b1c22c0e2b0d3819a25da66))
* **site:** add the generated API reference ([882b1c7](https://github.com/raslan/parallax/commit/882b1c7ebd65d9f8e1d7f754eb4bb3758e6ba999))
* **site:** add the more-links, colour strip, closing line and footer ([c8bc6fe](https://github.com/raslan/parallax/commit/c8bc6feac5d4781bed432e7547b049d4625dc42a))
* **site:** centre the landing hero, list in its own section ([7cfd1d8](https://github.com/raslan/parallax/commit/7cfd1d87cc938b9f87179641f8d195476dcfabdf))
* **site:** copy pass and a contents list for the docs intro ([0d34328](https://github.com/raslan/parallax/commit/0d3432832c24b35180a099a899d3d60fe023cc84))
* **site:** film the landing shots in all five themes and swap live ([72ba1c2](https://github.com/raslan/parallax/commit/72ba1c269c7bb960fd4a1ae86b35f1cf65dd96b4))
* **site:** footer links in the nav, bold buttons, fix stray nav glow ([1f1fcff](https://github.com/raslan/parallax/commit/1f1fcff4360b85576ff650e823a21351cbed515a))
* **site:** landing clips with a recorded virtual camera ([529d47d](https://github.com/raslan/parallax/commit/529d47d9474b1bb83f15ce81de9719a9f3e35917))
* **site:** list every feature on the docs home page ([49fd9d0](https://github.com/raslan/parallax/commit/49fd9d0f2ac060b7cc9c78898696792136771248))
* **site:** make the hero sentence the way into the five features ([17a9d47](https://github.com/raslan/parallax/commit/17a9d474b73b3a7f461e89fd9dd49bb2e765eb06))
* **site:** make the landing feature list larger ([308b308](https://github.com/raslan/parallax/commit/308b308aa07451ae7470295f2b30762b721ae2a7))
* **site:** make the landing page the home page, add the theme note ([931ca4c](https://github.com/raslan/parallax/commit/931ca4c9c6a2027f24a22bde2b0e511c953b958b))
* **site:** move Acknowledgements into the docs sidebar ([62d4160](https://github.com/raslan/parallax/commit/62d41600a78a53de150be46a2fd34c1975097774))
* **site:** move the colour strip under the hero, fold the closing CTA ([26c07d7](https://github.com/raslan/parallax/commit/26c07d72b6669147d225c42ae6c3610a9a57331c))
* **site:** name the download tools on three pages and narrow robots.txt ([b1d7c01](https://github.com/raslan/parallax/commit/b1d7c0178c2d2bf05823fffcf089faef580a9d04))
* **site:** number and separately underline the hero links ([77c7ef6](https://github.com/raslan/parallax/commit/77c7ef6a05edb5b6651351c85391b72ba7aed509))
* **site:** rework landing hero order, buttons, links and copy ([656e0e3](https://github.com/raslan/parallax/commit/656e0e3f5b7be378052cbd37e1fd2fb177cd0a82))
* **site:** rework the landing hero layout and feature list ([6956fe1](https://github.com/raslan/parallax/commit/6956fe1d5dac1e3697e5a5b54d845797adf2db19))
* **site:** scaffold fumadocs shell and move capture tooling ([eaa04dc](https://github.com/raslan/parallax/commit/eaa04dc420a6ede97c6f716db6918606525f876f))
* **site:** sidebar footer, theme picker and General Concepts ([78ec9f5](https://github.com/raslan/parallax/commit/78ec9f5d941766a9fdff9825d5e922f58061ce1e))
* **site:** use the app favicon ([9a4a027](https://github.com/raslan/parallax/commit/9a4a0277e977c55856077f0c06354df19d399709))
* **themes:** rename Nightfall to Parallax and Parallax to Elegance ([07cf04b](https://github.com/raslan/parallax/commit/07cf04b098a35d38016c10f176a2b2e9af3a5d24))
* **upscale:** add image load/save with exif and alpha ([f4b46c8](https://github.com/raslan/parallax/commit/f4b46c8bfcf5d728671728f9ff9562a1edf7cc6f))
* **upscale:** add image upscale API ([d8c8163](https://github.com/raslan/parallax/commit/d8c8163a1aed7c79a1c1ac9394f03afcb844f253))
* **upscale:** add image upscale page ([92ddc7e](https://github.com/raslan/parallax/commit/92ddc7e1f4a8f2418aeddf5f0425ecd7de20ea37))
* **upscale:** add model registry service ([018abb3](https://github.com/raslan/parallax/commit/018abb3abb926a9d89b85af4e45fabe823e5def2))
* **upscale:** add ncnn worker process and device choice ([bdb1d29](https://github.com/raslan/parallax/commit/bdb1d299d7df8b7fb2e2d7eeded7ca2a2d70dbe9))
* **upscale:** add replace originals option ([edc0cd7](https://github.com/raslan/parallax/commit/edc0cd7e57aa25ebd6b971290709b6ed7f619da6))
* **upscale:** add shrink-first resize method ([2973dca](https://github.com/raslan/parallax/commit/2973dca87a38698292c90366026e5b173e08b146))
* **upscale:** add the Natural tier and percentage pre-scale ([0309eff](https://github.com/raslan/parallax/commit/0309eff57dc6934eb27cc92648ffe0a1ac4bce89))
* **upscale:** add the Sharp tier (NERVE OTF fidelity) ([6ffdaee](https://github.com/raslan/parallax/commit/6ffdaee353dca4779eb7385fe3484e586aa107df))
* **upscale:** add tile planning and naming helpers ([a25820c](https://github.com/raslan/parallax/commit/a25820c8a66285383e261a5a10c020bd28ea49f7))
* **upscale:** add upscale job runner ([28d20cc](https://github.com/raslan/parallax/commit/28d20cc24e0d39e40acc6108783de0b5687df4ec))
* **upscale:** bundle ncnn upscaler models ([88e4c82](https://github.com/raslan/parallax/commit/88e4c828d2c8f344a42394b34be52b03c5b6ba10))
* **upscale:** replace the bundled models with Fast and Natural ([973d8a3](https://github.com/raslan/parallax/commit/973d8a30e2286bc97a525af553e245b63ce0173f))
* **video:** persist volume and mute to avoid deaf ears ([5be2b60](https://github.com/raslan/parallax/commit/5be2b60961fa3f7d4b84678054a2aeacd1bfad21))


### Bug Fixes

* **site:** cap the height of portrait screenshots ([31d4f1f](https://github.com/raslan/parallax/commit/31d4f1f2d243bb3c571a607680136766a73610f2))
* **site:** labelled github link, full-width docs layout ([292b6e3](https://github.com/raslan/parallax/commit/292b6e3faa5b757f7e328f282710c43696942a1a))
* **site:** ship the clips as H.264 only, WebM stalled on Windows ([b26b615](https://github.com/raslan/parallax/commit/b26b615029922189af042abe64675ea44f74b4a5))
* **site:** stop ignoring the docs route and content ([d3a5604](https://github.com/raslan/parallax/commit/d3a5604a5f54a1afb78639f0035fc6a641f2229b))
* **site:** use built-in github link, hide dev badge ([44f2d12](https://github.com/raslan/parallax/commit/44f2d120e3cc1a5d860ece0f5760a2c206adb2af))
* **upscale:** address review findings ([e3ce6ed](https://github.com/raslan/parallax/commit/e3ce6edbd789dcaf9072f8e194d90dbb94de4d39))
* **upscale:** install libegl1 so nvidia vulkan initialises in docker ([8624f76](https://github.com/raslan/parallax/commit/8624f7642299829f1781841cf4845f77306cd36e))


### Performance Improvements

* **site:** load the italic font after the page, match favicon ([a63c599](https://github.com/raslan/parallax/commit/a63c599ea560436d77859d07e224ed6044e216bb))

## [3.5.0](https://github.com/raslan/parallax/compare/v3.4.0...v3.5.0) (2026-11-02)


### Features

* add command palette for jumping between pages and actions ([46f8e14](https://github.com/raslan/parallax/commit/46f8e14e3047876e69f6f3c467f0ae98aad29d60))
* add context and overflow menus to file rows and cards ([3544ece](https://github.com/raslan/parallax/commit/3544ece573c0d78dc6193c953e896fd4708aea2b))
* add shared EmptyState and replace hand-rolled empty cards ([752e71c](https://github.com/raslan/parallax/commit/752e71c8fad87391681f315bd8d81a0738a78ef2))
* add shared QueryError with retry and adopt on list pages ([6409564](https://github.com/raslan/parallax/commit/6409564f4d9960dc72a53f3316d91e9d0452baf0))
* add skeleton loaders for lists, grids and route loading ([aba110a](https://github.com/raslan/parallax/commit/aba110af1ba3bdf87457a1f1532fd59459d617d7))
* add sticky selection bar for bulk actions ([94ccb28](https://github.com/raslan/parallax/commit/94ccb2861a707fedced808a4848fb93420372b1e))
* calendar date picker for date filter clauses ([49b4736](https://github.com/raslan/parallax/commit/49b47364ff142aa3d9bccb180a81619924a0e4b6))
* collapse advanced options in download and gallery forms ([962c572](https://github.com/raslan/parallax/commit/962c572ef126b83a462ba653a2299d7eb440d502))
* **compress:** selection dock and smart-select cards with totals ([eb91ab5](https://github.com/raslan/parallax/commit/eb91ab502b20e55b4269fedb27d879169e13ba48))
* drop or choose a cookies file in the cookies dialog ([c069a3c](https://github.com/raslan/parallax/commit/c069a3ca15a0ae383ae8e32d17f906f5728697e9))
* **galleries:** content type scope toggle in options panel ([86f5a80](https://github.com/raslan/parallax/commit/86f5a80d9f6ac926950f2d329db737275b0149fd))
* **galleries:** pass sleep-request through to yt-dlp lookups ([89d94e3](https://github.com/raslan/parallax/commit/89d94e3999ae10a8bd2cea4c9b40a896b5d909b1))
* **galleries:** per-list content type storage and api ([c72d388](https://github.com/raslan/parallax/commit/c72d388415d73361dcef5054011108b71a45e784))
* **galleries:** say when a run is up to date ([03c3bd3](https://github.com/raslan/parallax/commit/03c3bd35f93ac71d9280e192d0ecade2a9e25b90))
* **galleries:** skip archived youtube videos before resolving them ([1a1f564](https://github.com/raslan/parallax/commit/1a1f56486983660f1016e05650e7f1178d500d2a))
* **galleries:** swap filename characters other tools reject ([4281009](https://github.com/raslan/parallax/commit/4281009365dca65f79c93e5c8d6167f3124a0d2d))
* **galleries:** url lists, archive controls and yt-dlp options sheet ([6c470fb](https://github.com/raslan/parallax/commit/6c470fbc503d2d7604f3cecc54787c1b1d275f60))
* **home:** dashboard landing page driven by lifetime stats ([dbb247e](https://github.com/raslan/parallax/commit/dbb247e47600a22b5e08554b6ae5c8b17c4185c2))
* label icon-only buttons, sort headers and add a skip link ([1e5ccad](https://github.com/raslan/parallax/commit/1e5ccad9f155573045e0dce921bb92c91894d7d3))
* **player:** plan HLS up front and convert segments on demand ([f2ecd13](https://github.com/raslan/parallax/commit/f2ecd13522af88a9a99500705eff042f7c2d65aa))
* **player:** replace Plyr with Video.js 10 ([c12b520](https://github.com/raslan/parallax/commit/c12b520847fe528fc70483e2733834950f55234c))
* **player:** stream non-web-safe audio as live HLS ([c189cc6](https://github.com/raslan/parallax/commit/c189cc688a57d9a3181db4f46245dedf9342202f))
* **prune:** add filename search fields and name-group detection ([a564349](https://github.com/raslan/parallax/commit/a56434977f5f3501dd50687a4b20358b77e28491))
* **prune:** add path sandbox and media kind helpers ([0f6b5e3](https://github.com/raslan/parallax/commit/0f6b5e3aa043ec8267a6d9886fd8992e03af4191))
* **prune:** add the Prune page shell and root picker ([93ef28a](https://github.com/raslan/parallax/commit/93ef28a0f69daf9b0feac554d3daea8f6a52d8ed))
* **prune:** browse files with thumbnails, playback and live details ([7ec985d](https://github.com/raslan/parallax/commit/7ec985dfed249e2cd24fc27a4a19f24457143331))
* **prune:** browse folders with counts, sorting and breadcrumbs ([3e1e2b5](https://github.com/raslan/parallax/commit/3e1e2b5daeff882ef489e59316386bc6518e3ad9))
* **prune:** evict old thumbnails and probe image details ([de0aca3](https://github.com/raslan/parallax/commit/de0aca302fa2110bb4b3b32d7da0ba6b9befa903))
* **prune:** keep the open folder in the URL so Back works ([4da4977](https://github.com/raslan/parallax/commit/4da4977e703f061c1f370dfb6e938a4a231dcfdc))
* **prune:** list files and delete files or folders safely ([4007ef1](https://github.com/raslan/parallax/commit/4007ef18250df371bbd7efcd6a3735879427e3cb))
* **prune:** one scroller, drag-to-select and local folder card clamp ([ad041bb](https://github.com/raslan/parallax/commit/ad041bb793078dcdb0893838d2286aa36792af9e))
* **prune:** persist the chosen root folder ([36bd6ad](https://github.com/raslan/parallax/commit/36bd6ad1c779f3b2e8b91492377ab5cefad0ed1e))
* **prune:** probe file details with an in-memory cache ([f204f74](https://github.com/raslan/parallax/commit/f204f7463560874c9f72a113141794661d055de6))
* **prune:** record file deletes in the dashboard stats ([561bb4a](https://github.com/raslan/parallax/commit/561bb4acb65f93c05a15a51cf109e555022d1664))
* **prune:** sandbox video prepare to the chosen folder ([43de0e3](https://github.com/raslan/parallax/commit/43de0e3bc3a17f0c648fa0a330b6db7b996dc3d4))
* **prune:** scan the chosen folder into a cached counts tree ([ccbc6db](https://github.com/raslan/parallax/commit/ccbc6db999d3a51a3496a24573e6426600fa6e63))
* **prune:** search, group chips, select and delete flows ([9bd0da8](https://github.com/raslan/parallax/commit/9bd0da80b5d8285c009b1fa8f051aca3832943cf))
* **prune:** serve thumbnails and playback streams by path ([e3c7809](https://github.com/raslan/parallax/commit/e3c7809a3b33e1c14ec64e7bb6c67bdb133118d9))
* **prune:** sort files and folders with the shared sort controls ([fe48813](https://github.com/raslan/parallax/commit/fe488136870761a19d54e4c77419ffadac18b3ec))
* **prune:** unify sort controls, keep scroll on sort, add redact ([85276da](https://github.com/raslan/parallax/commit/85276da142816b4ddb4b249c5900c187440f0a33))
* resizable options column on Downloads and Galleries ([e8c224c](https://github.com/raslan/parallax/commit/e8c224c44e0bc46be75a7895de5c5adc1d582db2))
* searchable library picker and command-based filter menu ([476a974](https://github.com/raslan/parallax/commit/476a9743c96c1ff1acea07081dacb9cb7934947f))
* **select:** action dock for Toolbox, Merge and audio Compress/Toolbox ([af0d878](https://github.com/raslan/parallax/commit/af0d878e3e5a24ef4d316f3238d4242f62419ddc))
* **select:** drag a box to select files in grids and lists ([0e48252](https://github.com/raslan/parallax/commit/0e48252016b8e20883c1de6ccc7ea89e72b4635b))
* set the tab title per route with the active job count ([2d78ef8](https://github.com/raslan/parallax/commit/2d78ef8620331f8714b40035adfeff5ee780a987))
* **settings:** theme picker grid sized for 16 themes ([8e39db4](https://github.com/raslan/parallax/commit/8e39db48398d3875b9600554ba7d6741b1cfbe9b))
* shift-click range select in file and image selection lists ([735ba41](https://github.com/raslan/parallax/commit/735ba415cba0c83ed20711bf9d53228b48c23a53))
* show item count and total size in bulk delete confirmations ([c2ef8b3](https://github.com/raslan/parallax/commit/c2ef8b3f28c1bfdc70a8242b9790433e0d311204))
* show relative times with an exact-date tooltip ([22cbd8b](https://github.com/raslan/parallax/commit/22cbd8bee50010cfac30f59830a975abdb28bb0f))
* show settings panels as bottom sheets on phones ([6bbc3c6](https://github.com/raslan/parallax/commit/6bbc3c65256941d6c552027b730696ab6bc70930))
* show units inside duplicate-tolerance and trim number fields ([f9de364](https://github.com/raslan/parallax/commit/f9de364507710261c150060ee90ab794216773da))
* **stats:** count Cleanup, duplicate and image deletes as space saved ([cad0f60](https://github.com/raslan/parallax/commit/cad0f60a0a6eee3d917563897da1c4f6969a8694))
* **stats:** credit image quarantine and refund it on restore ([ba8065a](https://github.com/raslan/parallax/commit/ba8065a9d6cd0cc2a187ea275197d21b8bbd8b9f))
* **stats:** persistent file-agnostic stats store with clear option ([5c3b2ab](https://github.com/raslan/parallax/commit/5c3b2ab0b56e767a8b1919d1da0613c96d8ff4ee))
* table semantics and responsive columns for the Files list ([21ec4de](https://github.com/raslan/parallax/commit/21ec4deaa8d1a33ab3f2c66916a5783f93dd6222))
* **theme:** add eight classic palettes as a third group ([de5547d](https://github.com/raslan/parallax/commit/de5547dc4af03ef72748fde4c35fd55c3f5eed09))
* **theme:** colour conversion for imported themes ([243ae56](https://github.com/raslan/parallax/commit/243ae5692546d2ff2ecc822a472b3b87410cc9f3))
* themed tooltips for icon-only action buttons ([26467f9](https://github.com/raslan/parallax/commit/26467f94912231ae170716e951c926e451f8c788))
* **theme:** save the chosen theme server-side, no flash on load ([70d1c40](https://github.com/raslan/parallax/commit/70d1c40f94d0b7db663c6ae65fb0b2f2617785fc))
* **theme:** theme import script ([4d4caa7](https://github.com/raslan/parallax/commit/4d4caa7ac7f1b7acb26ee202435adfd1a963d802))
* toast when a job finishes and when cancelling one fails ([5902e07](https://github.com/raslan/parallax/commit/5902e07e0ee958a54700505223274d2f6735ea3a))


### Bug Fixes

* **audio:** skip files already at the target codec and bitrate ([fc06781](https://github.com/raslan/parallax/commit/fc067816405c3ba264432a9bc56b067685f90285))
* **build:** resolve config paths without __dirname ([6239bb1](https://github.com/raslan/parallax/commit/6239bb180d99f661d50083ae8e7b024c98dda592))
* **css:** keep hover-only row actions reachable on touch ([4f05989](https://github.com/raslan/parallax/commit/4f0598979496c2d4abb7443ffd91e90eea2b1209))
* **css:** keep text-xs..4xl line-heights as fixed rem lengths ([5f66408](https://github.com/raslan/parallax/commit/5f664082445aaa712e898855240ed18e2775cc74))
* **css:** keep the v3 placeholder colour on bare inputs ([c017686](https://github.com/raslan/parallax/commit/c0176866c7d519bfea0d5cc959554f5b8d11997c))
* **css:** restore the v3 system font stack ([a46b9cc](https://github.com/raslan/parallax/commit/a46b9ccc09e043b01212e38d8e5c4ea063708341))
* **downloads:** restore the gap under the trim start/end labels ([fde2433](https://github.com/raslan/parallax/commit/fde2433297501e7acd69001d478e1b83b343e067))
* **galleries:** keep new list selected, fewer archive counts, rate check ([ad8a686](https://github.com/raslan/parallax/commit/ad8a686b67de19293a2d63446363fdb6189deb76))
* **galleries:** restore stop-after-existing for youtube runs ([7121626](https://github.com/raslan/parallax/commit/7121626f6a1afc127f874d1c68ee951c0deab4e9))
* make the file card look clickable only when selectable ([e0fdbe5](https://github.com/raslan/parallax/commit/e0fdbe5ddc15223c44ddf6425e3f818def335e6e))
* menu background; selection bar shows size and a range hint ([27aae92](https://github.com/raslan/parallax/commit/27aae924aad659f630ce6fdfff419e4e23d3cb42))
* move temp outputs across filesystems with shutil.move ([9dfb345](https://github.com/raslan/parallax/commit/9dfb3457aba7118c459bdf6eb9bc03badbd29c01))
* **player:** letterbox tall videos instead of clipping them ([0791261](https://github.com/raslan/parallax/commit/079126107d8d5d7ca3af81ba6147026edf722d7e))
* **player:** wait for a superseded ffmpeg to exit before the next ([364e8b7](https://github.com/raslan/parallax/commit/364e8b7d200f88fcc61984c6f4c4a4fb9ff5bd86))
* **prune:** follow the shared progress bar and animation rules ([f278859](https://github.com/raslan/parallax/commit/f2788597db374f024ea0f11eb376a244797c4d00))
* **prune:** harden sandbox, scan reuse and empty-folder delete ([d571661](https://github.com/raslan/parallax/commit/d5716610aeb53d7692665f3ca2fc7b3bc436c496))
* **prune:** keep exit animation on partial deletes, drop stale listings ([1197ca2](https://github.com/raslan/parallax/commit/1197ca265e6e84120e6d810a6f0df85aa1c5ead5))
* **prune:** keep selection on reload, chunk deletes, add orientation ([a4f5602](https://github.com/raslan/parallax/commit/a4f5602745d72619e4bf4853391500216c6bcff7))
* **prune:** keep selection strictly within visible results ([0c03218](https://github.com/raslan/parallax/commit/0c032186fb0656a2cd645e790ef23d71ba9c4db1))
* **prune:** null details for malformed probe values instead of a 500 ([f3d602e](https://github.com/raslan/parallax/commit/f3d602e1be7a28da1a6d7ea25269e42856b062b8))
* **prune:** run routes off the event loop and settle scan races ([c69aeca](https://github.com/raslan/parallax/commit/c69aecaeaeb9c5a5d9f050845007f289a8eec6ba))
* **prune:** sandbox video prepare through the chosen folder ([b2d00de](https://github.com/raslan/parallax/commit/b2d00de796f0a81d9b340bb044b914e2c658472c))
* **prune:** scroll reset, worker chips and shared-scroll hardening ([a2b50a9](https://github.com/raslan/parallax/commit/a2b50a91e1f68fe8d714469100dab59cfdb81ec8))
* **prune:** stop collapsed chip children from stretching their row ([d2392ed](https://github.com/raslan/parallax/commit/d2392ede9baafad4078eec2033110d68e4f20cee))
* **prune:** suggest word and phrase chips instead of letter fragments ([047a17f](https://github.com/raslan/parallax/commit/047a17f7277ccb1779a423287b25343953494da2))
* **prune:** tighten thumbnail races and db session scope ([16106de](https://github.com/raslan/parallax/commit/16106de96f7cbb9b69ce8adb69298822204a5126))
* resolution filter compares the shortest side everywhere ([8341a67](https://github.com/raslan/parallax/commit/8341a675319a4ef70493c00b3529742932d36450))
* review fixes for stats counting and drag-select on the scrollbar ([1260f02](https://github.com/raslan/parallax/commit/1260f02b93ad911e80a60cec5b87b3da7e8f0fb3))
* **settings:** restore the theme preview pill radius ([718fa7d](https://github.com/raslan/parallax/commit/718fa7dbd6dff395bc6b1cc7937ada34150e45db))
* show an em dash for missing sizes and bitrates ([c7ed702](https://github.com/raslan/parallax/commit/c7ed702a91feaafd143102d46ee502cb62f22aa8))
* **stats:** take back saved space when an original is restored ([a9147bd](https://github.com/raslan/parallax/commit/a9147bd55f6e395dbf5bbe8536a47bb2ecd145c3))
* **theme:** lift destructive red on dracula, gruvbox and four more ([4e3ca0f](https://github.com/raslan/parallax/commit/4e3ca0f7342b971aa568865720912b36b75ab2f0))
* **theme:** lift destructive red on nord, one-dark and solarized ([eacb066](https://github.com/raslan/parallax/commit/eacb066ff8289bfe3f67e4f2deaca9a9e6a541f2))
* use tooltips on Originals restore and delete actions ([5739c05](https://github.com/raslan/parallax/commit/5739c057b96cb296e8525fdf9fa2e379e709da24))


### Performance Improvements

* lazy-load routes, plyr and query devtools ([40921a6](https://github.com/raslan/parallax/commit/40921a607e4bf584f76356e2e3540b51f120b373))
* **stats:** aggregate in SQL and cut days in the user's timezone ([ff6ce77](https://github.com/raslan/parallax/commit/ff6ce778ec2ffe64caffdab12b65a0c627620d02))

## [3.4.0](https://github.com/raslan/parallax/compare/v3.3.0...v3.4.0) (2026-10-11)


### Features

* add better gallery parsing for youtube and better file layout ([cf292c2](https://github.com/raslan/parallax/commit/cf292c2977bd6d7f7d2a3bb2ee10dc2f488ba8d6))
* add subtitle fallback ([8f949e0](https://github.com/raslan/parallax/commit/8f949e035c822012d45d66586d3423b0153e37e3))
* **splice:** add copy and re-encode ffmpeg builders ([baf7a8d](https://github.com/raslan/parallax/commit/baf7a8d4431b3e883869b3dc0030c13d4ccd544d))
* **splice:** add merge compatibility and concat helpers ([6af276f](https://github.com/raslan/parallax/commit/6af276ff5cb787bd4bc15513dae1dde9ad435351))
* **splice:** add preflight, merge and cpu-retry endpoints ([5ca6eb1](https://github.com/raslan/parallax/commit/5ca6eb1230267b888a70919af7763fad6fd5a120))
* **splice:** add Splice page with merge tab and nav entry ([7903834](https://github.com/raslan/parallax/commit/7903834936f9ed938a181540b82e606534e22d64))
* **splice:** run merge job with verify and safe originals move ([691ec05](https://github.com/raslan/parallax/commit/691ec058ad3690cb2e927dbfdd7b182d4f31dab1))


### Bug Fixes

* **splice:** debounce the output name before preflight ([55db519](https://github.com/raslan/parallax/commit/55db519fb2b55ba0410da26a05ffe97ef084ae1d))
* **splice:** handle rotation, vaapi, session scope and name races ([c32059b](https://github.com/raslan/parallax/commit/c32059b8190bf641a2b02b6646077dce7b49b42b))
* **splice:** keep order list visible and word the progress banner ([cd4f4d8](https://github.com/raslan/parallax/commit/cd4f4d88ae0ea3cf9c40bf1cbfd500d7932d94db))
* **splice:** show preflight errors, add CPU switch, reorder by id ([d2da012](https://github.com/raslan/parallax/commit/d2da012c965ab1c6c0071d00a75c917d2bde114c))
* **splice:** support vaapi like compress and harden failure paths ([ee74b01](https://github.com/raslan/parallax/commit/ee74b01132a76c7623fb828b09c07560b737abdb))

## [3.3.0](https://github.com/raslan/parallax/compare/v3.2.0...v3.3.0) (2026-09-25)


### Features

* add resolution selection option to Compress ([f4cef55](https://github.com/raslan/parallax/commit/f4cef55dabfe2a4c7566d9ca574908205b47f882))


### Bug Fixes

* add several cleanup fixes to gallery and toolbox consistency ([f662c18](https://github.com/raslan/parallax/commit/f662c18bda73d96010408346b5e2a4788e4113b9))
* **jobs:** roll back before marking a job failed in every job handler ([e5b4f55](https://github.com/raslan/parallax/commit/e5b4f55a0992c53e7b6e2f3fc49d747ec1d7103c))
* **scan:** stop watcher racing scans and leaving jobs stuck running ([d8266e1](https://github.com/raslan/parallax/commit/d8266e15a4ef4a88af91bb27d95b9e34521effb6))


### Performance Improvements

* **images:** defer scan thumbnails to a follow-up job and lazy endpoint ([de21cf2](https://github.com/raslan/parallax/commit/de21cf2bd4ff69d45cfe0e6d0d4994170b25711b))

## [3.2.0](https://github.com/raslan/parallax/compare/v3.1.1...v3.2.0) (2026-09-12)


### Features

* update downloader flow dependency and name resolution ([a144646](https://github.com/raslan/parallax/commit/a144646f37525f6a2bd88a6951ed0fba1bb1b50f))

## [3.1.1](https://github.com/raslan/parallax/compare/v3.1.0...v3.1.1) (2026-09-11)


### Bug Fixes

* respect max_concurrent_jobs for every kind of job especially scans ([54d15d9](https://github.com/raslan/parallax/commit/54d15d94dc3480edaf56f528296b7d08bd6daedb))

## [3.1.0](https://github.com/raslan/parallax/compare/v3.0.0...v3.1.0) (2026-09-11)


### Features

* **compress:** stage transcode temp output on a mounted scratch dir ([1f4d626](https://github.com/raslan/parallax/commit/1f4d6263824d40aa32e9d0b51a6bbe804191b80f))
* **settings:** split job-queue and audio concurrency settings ([160dfb5](https://github.com/raslan/parallax/commit/160dfb5d84d053831dbd4d220e3c6105e657c9f8))


### Bug Fixes

* **gpu:** least-loaded scheduling, redefine concurrency as per-GPU ([1c876f6](https://github.com/raslan/parallax/commit/1c876f600139ae07ec149a40cbceae6a185fbabb))

## [3.0.0](https://github.com/raslan/parallax/compare/v2.10.0...v3.0.0) (2026-09-11)


### ⚠ BREAKING CHANGES

* **docker:** collapse to a single slim image

### Features

* add nightly releases (we go into the night) ([2f1480f](https://github.com/raslan/parallax/commit/2f1480f9a2cc879779c8a517b96759e2efce1be4))
* **compress:** distribute compress jobs across detected GPUs ([c6939f8](https://github.com/raslan/parallax/commit/c6939f83da1556c9bc7491f97385ebbcbc796d7a))
* **docker:** collapse to a single slim image ([7fc0b6d](https://github.com/raslan/parallax/commit/7fc0b6d46d2bb73a368ea543f6edbce6a0f480e2))
* **gpu:** add GPU device detection service ([bf206da](https://github.com/raslan/parallax/commit/bf206da5b2d0970916017abb66e4d06165af55d4))
* **gpu:** add GpuPool work-stealing scheduler ([490b585](https://github.com/raslan/parallax/commit/490b58535efefd52094125d8834379f3ab731803))
* **settings:** show detected GPU hardware in transcoding hint ([304cc11](https://github.com/raslan/parallax/commit/304cc111e0d6f7f6f0d7e0ea8dda300d60658f28))
* **settings:** surface detected GPUs, raise concurrency ceiling to 32 ([1659a51](https://github.com/raslan/parallax/commit/1659a5178343ebff365c84d7bca5a2a7173bc773))
* **toolbox:** distribute toolbox re-encodes across detected GPUs ([7e4b910](https://github.com/raslan/parallax/commit/7e4b910631186d62ccc98ceb4de23846182ea1a9))
* **toolbox:** pin GPU device on toolbox re-encode path ([a2d2228](https://github.com/raslan/parallax/commit/a2d222897501e1ec2485e68a1c3f4350127e4ef1))


### Bug Fixes

* **backend:** move onnxruntime cpu pin into requirements.txt ([b8e43e1](https://github.com/raslan/parallax/commit/b8e43e1cadaf4dc9a4a90698e9cb4700ede52696))
* **docker:** use jellyfin-ffmpeg in cuda/rocm stages ([e11eea9](https://github.com/raslan/parallax/commit/e11eea98de6e2c498b7c5eebea07fa6be528849a))
* **docker:** use trixie jellyfin-ffmpeg deb to match base image ([e73adf8](https://github.com/raslan/parallax/commit/e73adf8e4c9311ac3b06d1104edcefda0dcd5f21))
* **frontend:** remove dead VITE_RUNTIME and whisper job-type checks ([2848d18](https://github.com/raslan/parallax/commit/2848d187e0f087971a9f2e8c33d90f69ac3ac89d))
* **gpu:** don't double-count an NVIDIA card as a separate VA-API device ([5782311](https://github.com/raslan/parallax/commit/57823110c308471fbfdf2aa2d5a7cf46f456e52a))
* **landing:** single-image deploy content, swap demo gif for png ([50f875e](https://github.com/raslan/parallax/commit/50f875ed9158e68f5309829bd744ffdd7f5811d8))
* **nudenet:** force CPU execution provider ([d409385](https://github.com/raslan/parallax/commit/d409385a564d8d29aeb6fd5b835d687a792ed668))
* use dynamic hwaccel for nvidia and rocm cards to not be icy slow ([cc03abc](https://github.com/raslan/parallax/commit/cc03abc80597ba7d5f55f39f20d04e9c2d07256e))

## [2.10.0](https://github.com/raslan/parallax/compare/v2.9.0...v2.10.0) (2026-09-11)


### Features

* **identify:** group custom-show subfolders as seasons ([adf6c8b](https://github.com/raslan/parallax/commit/adf6c8b6fb4a8327995c4a6c628649919f98cbb0))

## [2.9.0](https://github.com/raslan/parallax/compare/v2.8.0...v2.9.0) (2026-09-11)


### Features

* add a better handler for mouse events in portals ([4f2e6a1](https://github.com/raslan/parallax/commit/4f2e6a12ad916822a5821b90753000fd7176bcbe))
* ignore compressing media when audio files are mid job ([2fc45fe](https://github.com/raslan/parallax/commit/2fc45fe438ff96cc16861e862b17d83f92fc3915))

## [2.8.0](https://github.com/raslan/parallax/compare/v2.7.0...v2.8.0) (2026-09-10)


### Features

* adjust audio tuning and compression parametric name and scan ([eda4e5d](https://github.com/raslan/parallax/commit/eda4e5dd037e77fb9a790e838be0076d46a71beb))

## [2.7.0](https://github.com/raslan/parallax/compare/v2.6.0...v2.7.0) (2026-09-10)


### Features

* **audio:** add audio_fingerprint column and audio job types ([c8461b5](https://github.com/raslan/parallax/commit/c8461b5bf8e2f4e6ed448d3255b4c957371c5e05))
* **audio:** add audio-toolbox job runner and start endpoint ([449c1f0](https://github.com/raslan/parallax/commit/449c1f0a9442f59a415f9f7a643fd390be146009))
* **audio:** add bulk delete endpoint for audio files ([847bc38](https://github.com/raslan/parallax/commit/847bc38038fac75d2a46955b5170feddb14017c1))
* **audio:** add Cleanup page with query-builder filters ([3cb3f3d](https://github.com/raslan/parallax/commit/3cb3f3daf35d286c1cc8f5f321406ffb9cff642b))
* **audio:** add Duplicates page with client-side clustering ([437e5d7](https://github.com/raslan/parallax/commit/437e5d74000b9ebcabd6e420ba66ea2ff61b37ae))
* **audio:** add Files page ([8a5fa34](https://github.com/raslan/parallax/commit/8a5fa34d53ce72c7911161e57d3e38bb6dd5da75))
* **audio:** add fingerprint extraction job and find-duplicates route ([94f0493](https://github.com/raslan/parallax/commit/94f0493d00587dcfd1254b138a5d58283374ba05))
* **audio:** add toolbox ffmpeg command builders ([ee357ff](https://github.com/raslan/parallax/commit/ee357ff76448b30827bfc501233baf5412562cdf))
* **audio:** add Toolbox page with trim, channel fix and normalize ([d14ab84](https://github.com/raslan/parallax/commit/d14ab84324c1ddfcfcc25c1f03bdef1fff3135ef))


### Bug Fixes

* **audio:** cleanup no-libraries empty state and duplicates parity ([1fae649](https://github.com/raslan/parallax/commit/1fae64956fe652660bc1549118221a82908a2bef))
* **audio:** guard find-duplicates against a concurrent extraction job ([df9f2cc](https://github.com/raslan/parallax/commit/df9f2cc58f6927894cfa18b1d8a6b87756c8e707))
* **audio:** guard trim inputs and originals-collision naming ([4744d05](https://github.com/raslan/parallax/commit/4744d05db7ea3a68f6ea9d8cf35a2f5e70f9e178))
* **audio:** keep list-row play glyph always visible without a thumbnail ([0a9428c](https://github.com/raslan/parallax/commit/0a9428c3dcca79a1f6e47ca81f5443cc44655b6e))
* **audio:** match toolbox add-fix flow and keep-originals to video ([666dbac](https://github.com/raslan/parallax/commit/666dbac9b09876ff7cb4711d93c4ea00fefe973a))
* **audio:** report toolbox job progress on the 0-100 scale ([5827ff8](https://github.com/raslan/parallax/commit/5827ff82b0ebb11fc7779fa911a05b04020195a5))
* **audio:** stamp processed_files when the fingerprint job finishes ([9d38087](https://github.com/raslan/parallax/commit/9d38087ea27ff9959188aceff69a6d70159ca37a))
* **originals:** always refetch the originals list on mount ([9690711](https://github.com/raslan/parallax/commit/96907114de593c299a9b05e06b97ffedeaa5a0ff))
* **ui:** keep list-row separators visible and drop dead group class ([42e1fc0](https://github.com/raslan/parallax/commit/42e1fc07d0e3d19d7c604a0b803c4281cf575169))
* **ui:** restore list-row thumbnail as the play affordance ([2ac611a](https://github.com/raslan/parallax/commit/2ac611abe1ec034a95b4432025ed9a1ff6022018))

## [2.6.0](https://github.com/raslan/parallax/compare/v2.5.0...v2.6.0) (2026-09-09)


### Features

* **audio:** add audio compressor with no-upconvert guard ([87f8c02](https://github.com/raslan/parallax/commit/87f8c023141eee9f599821955755570638166c8f))
* **audio:** add audio library and file pydantic schemas ([524b1fa](https://github.com/raslan/parallax/commit/524b1faca1c054bbf7a2e1ac4b19451051f224a5))
* **audio:** add audio library scanner ([f05ee4e](https://github.com/raslan/parallax/commit/f05ee4eaa5906aacbf25dc2f79ca46f858b02c05))
* **audio:** add audio-compress router ([e89afcb](https://github.com/raslan/parallax/commit/e89afcb2c4a93b749c9e893fab4fba48e8a91a01))
* **audio:** add audio-files list, stream and live SSE routes ([e48608c](https://github.com/raslan/parallax/commit/e48608cf16aa6b76986d1efdfcef4c8185997ace))
* **audio:** add audio-libraries router ([bf54a12](https://github.com/raslan/parallax/commit/bf54a12af38c90f73d944df9de1c4e318694c031))
* **audio:** add AudioLibrary and AudioFile models ([50855c6](https://github.com/raslan/parallax/commit/50855c6f84274bf2b7124168404a848cb9487176))
* **audio:** extend filesystem watcher to audio libraries ([6a50f02](https://github.com/raslan/parallax/commit/6a50f0286ad49c0de840946941f519d5156adc6a))
* **audio:** frontend pages, api layer and nav section ([8b362d8](https://github.com/raslan/parallax/commit/8b362d83a9d0667086c55129100a0da07e1642bb))
* **nav:** mobile bottom bar and N-section header ([fe9258a](https://github.com/raslan/parallax/commit/fe9258a158319f38b6229ab7041e391509a02bcf))


### Bug Fixes

* **audio:** align Compress + Libraries pages with the video equivalents ([1ecc021](https://github.com/raslan/parallax/commit/1ecc021bab09a86dc42869f76e17dae8de62c8ed))
* **audio:** scope job filters, wire scan toggle, purge audio data ([8f12f72](https://github.com/raslan/parallax/commit/8f12f72a8de2cdac97cc5fbed7c11221db955a3c))
* **downloads:** keep the yt-dlp filename template slash-safe ([60dea10](https://github.com/raslan/parallax/commit/60dea10edc67316b1f2ef7435394e98a3351efb6))
* **nav:** label header tabs, clear bottom bar over page action bars ([bfc3bca](https://github.com/raslan/parallax/commit/bfc3bca04b905ececd2ec057a5489349adb32812))
* **stream:** sweep the remux cache on boot and on a timer ([fe269c2](https://github.com/raslan/parallax/commit/fe269c2d7aaf7663edf28bcd79d165d106ff9a8d))

## [2.5.0](https://github.com/raslan/parallax/compare/v2.4.0...v2.5.0) (2026-09-09)


### Features

* add more shadcn native components and replace handrolled ([1c3047d](https://github.com/raslan/parallax/commit/1c3047df2c74dd69c3b5737426ead95a49c4ecd2))
* add the ability to move identified folders sort of like import ([3ba12e6](https://github.com/raslan/parallax/commit/3ba12e64369f2d91b86cbe34d3724d5aaeb62465))
* **downloads:** per-uploader folders, chapter embed, tidy rate options ([f46747b](https://github.com/raslan/parallax/commit/f46747bf0b5f50efd30c658fc54b6ecc930085d0))
* **duplicates:** default pHash compare mode to first-frame ([095e386](https://github.com/raslan/parallax/commit/095e3864d4746467ee195fffc2eef2cf82e417e1))
* **fs-watcher:** full disk reconcile each fire plus periodic sweep ([00f2145](https://github.com/raslan/parallax/commit/00f21450946cad22a111f939465a53607bbd18a6))
* **galleries:** add /galleries API router ([097e403](https://github.com/raslan/parallax/commit/097e403356f77fe83f42097437d09df33226a09d))
* **galleries:** add /galleries page and gallery-dl downloader UI ([38d255c](https://github.com/raslan/parallax/commit/38d255cfac4a6abf0e0e1a343c083d6c95a96ef9))
* **galleries:** add gallery_downloads model and startup wiring ([c4ca2a1](https://github.com/raslan/parallax/commit/c4ca2a132de9a73bb61fd543ff3b7a59cc2d345c))
* **galleries:** add GalleryOptions schema and settings plumbing ([e334c33](https://github.com/raslan/parallax/commit/e334c3306f42ebfd9ef2c0b73b16930e7961536b))
* **galleries:** build gallery-dl command from options ([bbc6318](https://github.com/raslan/parallax/commit/bbc631860fd594c145f494e83363c09f4e7ad94a))
* **galleries:** gallery-dl cancel and binary management ([61c972c](https://github.com/raslan/parallax/commit/61c972c70dd6f5c013ec41f4c6981a18813d1a4c))
* **galleries:** gallery-dl subprocess worker and progress parser ([3a023fb](https://github.com/raslan/parallax/commit/3a023fb77d615a0ff29f03fbde996924fc506b59))
* **galleries:** stream gallery-dl output to a live expandable log ([deaf1c7](https://github.com/raslan/parallax/commit/deaf1c73e91bc81ae250f60e46cf248c42040582))
* **identify:** custom-show mode for playlists with no TMDB entry ([0ce9b0b](https://github.com/raslan/parallax/commit/0ce9b0bb17523fa62532bd847c223155647fe911))
* **identify:** don't auto-open TMDB search when no API key is set ([5f5e051](https://github.com/raslan/parallax/commit/5f5e051b44cc8098f13584bb02594809a49ff636))
* **identify:** drag-reorder + editable episode number in custom show ([3287d09](https://github.com/raslan/parallax/commit/3287d09e0f6254b0c7a10bece44bb1df14461de2))
* **identify:** generate show + season artwork for custom shows ([3076927](https://github.com/raslan/parallax/commit/3076927a54e9b37b3fbb4c8095fda2e20e2a37d6))
* **identify:** offer custom show from the empty TMDB search results ([6e51d87](https://github.com/raslan/parallax/commit/6e51d879e970d84eec7f8d305c6898918da8c34c))
* **identify:** rework page into one full-width workspace ([1cce0cf](https://github.com/raslan/parallax/commit/1cce0cf78db7c5be1c7cb58425b6b4d0f41a90a0))
* **identify:** show TMDB episode stills in the match list ([7f2cdc8](https://github.com/raslan/parallax/commit/7f2cdc846dbb349a10749096a15db246d0734675))
* **images:** on-demand phash/content-scan extraction for image pages ([c6d1ece](https://github.com/raslan/parallax/commit/c6d1ece45ed52cb505b67b7099e69ea09c910f6b))
* **themes:** add neutral theme set with Parallax as new default ([51d5e9b](https://github.com/raslan/parallax/commit/51d5e9bd6c92a7ea5a24a5b634be31b240ae30b5))
* **ui:** shadcn Select + Checkbox, replace all native ones ([9275e20](https://github.com/raslan/parallax/commit/9275e209a2a8ec5277806e4ec8afa85db23d85e8))
* update download flows to use concurrent download streams ([bf8d1eb](https://github.com/raslan/parallax/commit/bf8d1ebfe80df8a3509c0153d9a0288381a3ce91))


### Bug Fixes

* **galleries:** fetch nightly via tarball not git, handle update failure ([ad2301a](https://github.com/raslan/parallax/commit/ad2301a23359237f3b8f1845b7b7f53122cfa92b))
* **galleries:** guard external link, harden numeric option parsing ([4fefc65](https://github.com/raslan/parallax/commit/4fefc65a30f5ccce69700d2eaa426ed57c4e41d8))
* **galleries:** log gallery-dl argv with cookies path redacted ([8f1f10c](https://github.com/raslan/parallax/commit/8f1f10c68f9587d081a7a0e412ee72f4ecff9685))
* **galleries:** parse gallery-dl stdout — --print suppressed downloads ([deca780](https://github.com/raslan/parallax/commit/deca780b4aeb14fe7a0f87c927be33eed202d9a9))
* **galleries:** pip-install gallery-dl instead of a glibc-bound binary ([f43518a](https://github.com/raslan/parallax/commit/f43518a83f6ab34646eed984ecb91a87ef2e8477))
* **galleries:** pre-clean stale pip backup dir before atomic swap ([5632483](https://github.com/raslan/parallax/commit/56324831a854db3c5412b65ea328dab2de72a7b1))
* **galleries:** snapshot opts, partial-file cleanup, kill under lock ([4088af6](https://github.com/raslan/parallax/commit/4088af69fc113365f81fc4a8fb1fca373de11219))
* **galleries:** tighten error match and refresh stale comment ([a0d338c](https://github.com/raslan/parallax/commit/a0d338c96e8cf68785e27f6d40c767e643c75902))
* **galleries:** use argv-safe sentinels — NUL bytes crash Popen ([07b52cc](https://github.com/raslan/parallax/commit/07b52ccd9ac48af99677e52f4d89708d285f4813))
* **grid:** pad virtualized scroll box so card rings aren't clipped ([54b0fae](https://github.com/raslan/parallax/commit/54b0fae7b5133929501b6adb04f6c409f62ba619))
* **identify:** pad TMDB search results below the search bar ([5397e8f](https://github.com/raslan/parallax/commit/5397e8f5a94a13e51682e295c7f31cf83bb41fee))
* **identify:** read mkv date tags, fix the sort toggle, add Added sort ([6e94040](https://github.com/raslan/parallax/commit/6e940403121e11e8aaa39d9c7a44173324e6733b))
* **logging:** configure root logging so app-level logs are emitted ([c3fadc3](https://github.com/raslan/parallax/commit/c3fadc36e2b1b56db34909f287fe790db5c3b97f))

## [2.4.0](https://github.com/raslan/parallax/compare/v2.3.0...v2.4.0) (2026-09-05)


### Features

* add bulk subtitle sync functionality ([290aafa](https://github.com/raslan/parallax/commit/290aafa779ebafaf5d9acf9b63d30732601c5d42))

## [2.3.0](https://github.com/raslan/parallax/compare/v2.2.0...v2.3.0) (2026-09-04)


### Features

* **subtitles:** add auto-sync, per-language delete, Subs folder scan ([39b52c0](https://github.com/raslan/parallax/commit/39b52c0bba578973aca3634c61e87cb76d1cd8b3))

## [2.2.0](https://github.com/raslan/parallax/compare/v2.1.0...v2.2.0) (2026-09-04)


### Features

* update readme ([c43af42](https://github.com/raslan/parallax/commit/c43af42af60533d6fc263e0796374149df25310e))

## [2.1.0](https://github.com/raslan/parallax/compare/v2.0.0...v2.1.0) (2026-09-04)


### Features

* **duplicates:** add audio fingerprint extraction and comparison ([58effe1](https://github.com/raslan/parallax/commit/58effe1a744566b5dc760f86b9afed1e62aa20a9))
* **duplicates:** add byte_hash and audio_fingerprint columns ([20c8915](https://github.com/raslan/parallax/commit/20c891513e1fed3bb8b75ff828af0fdd23fa47df))
* **duplicates:** add byte-hash exact-copy detection ([22811a2](https://github.com/raslan/parallax/commit/22811a293856ee155f5e2874c760c40fdd9a7de0))
* **duplicates:** add free-tier funnel scoping for extraction ([fd202fa](https://github.com/raslan/parallax/commit/fd202fa89f4e1e30bb2832b18694c310e3128ea3))
* **duplicates:** client-side clustering engine ([487515e](https://github.com/raslan/parallax/commit/487515e91f414f948e79fca7e5a3f72ae9085905))
* **duplicates:** expand criteria API, add duplicate-files endpoint ([5e1ff4e](https://github.com/raslan/parallax/commit/5e1ff4eea82b970b82810bd972eb5ff7f1ee5b88))
* **duplicates:** expand criteria types, add duplicate-files client ([45344d3](https://github.com/raslan/parallax/commit/45344d385d41260c0d451a081705fd42631691a8))
* **frontend:** add animation base and radix popover/sheet primitives ([b1dc2cb](https://github.com/raslan/parallax/commit/b1dc2cbf8be214d4ba10854a9d7a677110d247e5))
* **frontend:** add Header with section tabs and mobile nav drawer ([9540ef4](https://github.com/raslan/parallax/commit/9540ef45573f5cd2cbe106bf10b4f3b81d44b06e))
* **frontend:** add JobRadialIcon live job progress indicator ([11ed734](https://github.com/raslan/parallax/commit/11ed73459bdaab16082a6142a65aed96423ce63e))
* **frontend:** add JobsMenu header popover ([0ac10fb](https://github.com/raslan/parallax/commit/0ac10fb872f57e7d024168f5321089dedbe401c1))
* **frontend:** add nav-config with section list and routeToTab ([faf6442](https://github.com/raslan/parallax/commit/faf64420bb711ec32a0d0e7cc1f45605ddacb36e))
* **frontend:** add useJobsFeed hook owning the jobs SSE stream ([85933f0](https://github.com/raslan/parallax/commit/85933f0483e2fc3c60695f82adfa158f850150d2))
* **frontend:** jobs page reads shared feed and honors ?focus ([627caca](https://github.com/raslan/parallax/commit/627caca687074b8bab86b8a2f24bfe8cbd0d6a86))
* **frontend:** section-tab header shell replaces grouped sidebar ([b4b7a84](https://github.com/raslan/parallax/commit/b4b7a8457716bb086f0704461e0bd964852ce937))
* **nav:** conditional media nav items + sliding tab indicator ([96acc38](https://github.com/raslan/parallax/commit/96acc381e66a06d342eacadb5825e08435ab0da6))
* update duplicates backend structure ([699fb85](https://github.com/raslan/parallax/commit/699fb85d5a6f46a70a3a629db07402809c2855f2))


### Bug Fixes

* **duplicates:** collapse criteria panel, grid fills height ([a7319f2](https://github.com/raslan/parallax/commit/a7319f2d2e3cb94ec0723f25d7d538d26a3298f2))
* **duplicates:** contain scroll chaining, clip page overflow ([f7ce42d](https://github.com/raslan/parallax/commit/f7ce42d05bbce5f4a0b8da016723915325132590))
* **duplicates:** correct pHash precision and funnel staleness gaps ([ff60d38](https://github.com/raslan/parallax/commit/ff60d3871acef267badac96b11fa94b6145ac215))
* **duplicates:** revert Duplicates.tsx, keep for Task 11 ([12ab189](https://github.com/raslan/parallax/commit/12ab189ba639025db7a3882a40f76389dfb18d58))
* **duplicates:** revert overflow-hidden, it killed grid scrolling ([073f0ef](https://github.com/raslan/parallax/commit/073f0ef1ad1efbe3cf3543d0c80131c361cd9310))
* **duplicates:** virtualize files within each group too ([f472cb4](https://github.com/raslan/parallax/commit/f472cb485352d85da7638ebf8996f15f099b85ab))
* **frontend:** address code-review findings from v2.1 query migration ([065592b](https://github.com/raslan/parallax/commit/065592ba8dd88e702dbbff043a8b8589967edbb7))
* **frontend:** shell touch targets, job status labels, focus log expand ([03f905d](https://github.com/raslan/parallax/commit/03f905da593106510dab47609ba1ee3c2f64a109))
* **frontend:** wire mobile nav drawer title/description for a11y ([eaa2ee2](https://github.com/raslan/parallax/commit/eaa2ee2967fa0877ff59c2708e0c8d56738983ec))


### Performance Improvements

* **duplicates:** virtualize group list, cap audio fingerprint decode ([5ac320d](https://github.com/raslan/parallax/commit/5ac320d31f08a729a71ea15ae0a0b36a9af7bb06))
* **duplicates:** worker clustering, tracked thumbnail job, trim headers ([19afecb](https://github.com/raslan/parallax/commit/19afecb6d72ffe22ff299ff7dfce64c7db2a9c61))

## [2.0.0](https://github.com/raslan/parallax/compare/v1.16.0...v2.0.0) (2026-09-03)


### ⚠ BREAKING CHANGES

* remove corrupt-file smart-select and stale job-type labels
* remove Max keyframes per video setting
* remove corruption UI from Files page
* remove AI-scan and corruption-check buttons from Libraries page
* remove corruption detection
* remove video AI scan (NudeNet-on-video)

### Features

* **backend:** one-time cleanup of leftover CLIP model files on startup ([b4ffa05](https://github.com/raslan/parallax/commit/b4ffa059a975527159ccff2e891f884e33de3068))
* **backend:** track filesystem mtime separately from content date ([7f9de06](https://github.com/raslan/parallax/commit/7f9de061eb21b0cc1e6b980bd3cfae2099e3aa66))
* **frontend:** add composable clause evaluator with tests ([49f28e1](https://github.com/raslan/parallax/commit/49f28e1e8143e4f654d570016318886d5baec061))
* **frontend:** add QueryBuilder clause-pill UI component ([1cf8b75](https://github.com/raslan/parallax/commit/1cf8b756194d2a1ddb9f26c324ef568e994f8d1b))
* **frontend:** add size/orientation/date/no-detections filters ([7fc0f34](https://github.com/raslan/parallax/commit/7fc0f342bd38ef43329f17706e15579d0f38fd73))
* **frontend:** add useQueryBuilder hook for clause CRUD state ([5872d1e](https://github.com/raslan/parallax/commit/5872d1e9fc3556420cc3e06a0207c93c6b0dcb92))
* **frontend:** grid size control, content/file-added date columns, card contrast ([b259762](https://github.com/raslan/parallax/commit/b259762eff2bf494d8e6262708894c1e7560467c))
* **frontend:** rebuild Cleanup filtering as a composable query ([2b16d72](https://github.com/raslan/parallax/commit/2b16d72ec45832a7e7da400c9ab810a5a71b6c06))
* **frontend:** rebuild Content Review filtering as a composable query ([ed5a88b](https://github.com/raslan/parallax/commit/ed5a88bd13f98e02fe4c42fb2110f532fd263568))
* **frontend:** redesign add-filter menu as a wider grouped popover ([796fc86](https://github.com/raslan/parallax/commit/796fc86194db5e109e0630dc01fe9577814e50ce))
* **frontend:** sliders and presets in the query-builder editor ([47a5960](https://github.com/raslan/parallax/commit/47a596031f475db3aab352f7cb7eadff1e6225d9))
* remove AI-scan and corruption-check buttons from Libraries page ([4351b03](https://github.com/raslan/parallax/commit/4351b03fa64e2698e413896dd78953d4f55faea5))
* remove corrupt-file smart-select and stale job-type labels ([8e258d9](https://github.com/raslan/parallax/commit/8e258d98c9a96821183fc6bf57471a6395217b59))
* remove corruption detection ([f5e7390](https://github.com/raslan/parallax/commit/f5e73905c7610b15c66432fb6fa17f87f3fcdf9f))
* remove corruption UI from Files page ([eb8e13e](https://github.com/raslan/parallax/commit/eb8e13ed0f2964ab25d6d6861b1092788dedf4aa))
* remove Max keyframes per video setting ([057b8e6](https://github.com/raslan/parallax/commit/057b8e67d136e6a09077bb9c41edcb96ae9f2f77))
* remove video AI scan (NudeNet-on-video) ([86eee21](https://github.com/raslan/parallax/commit/86eee214fa6472f5f415be269049cfceccc88a89))
* **settings:** make mission control the default theme ([b49736b](https://github.com/raslan/parallax/commit/b49736bc445bc7021daf1c3ce0fec4fd2a23d87a))
* **video:** generate thumbnails lazily on first request ([36ff3c2](https://github.com/raslan/parallax/commit/36ff3c29e8d15a1275c1df065e661db7919fa347))


### Bug Fixes

* **backend:** remove CLIP from scan pipeline, fix extraction-resolution floor ([9969aaf](https://github.com/raslan/parallax/commit/9969aaf7f311a7b588127ff2aa5d17d1c379cced))
* **backend:** remove CLIP tests and orphaned schema left over from removal ([d05bfaf](https://github.com/raslan/parallax/commit/d05bfafbfd7b137dc8ab179f6b3124bbc59c2283))
* **backend:** remove stale video model import and guard dead-table cleanup in init_db ([4f4c653](https://github.com/raslan/parallax/commit/4f4c6531f4db77b0f698d53319681d8fe83aecb8))
* **backend:** serialize file_mtime in file/image list endpoints ([9e7f2c7](https://github.com/raslan/parallax/commit/9e7f2c7e6f8f1c78c843524ff3cbd27c494fa0be))
* **backend:** stop serving stale thumbnails from deleted files ([016e574](https://github.com/raslan/parallax/commit/016e574f0150bc0c83d6352f91c0a622c8c8099c))
* **frontend:** collapsible floating controls on Compress/Toolbox ([1af9af0](https://github.com/raslan/parallax/commit/1af9af0ad4b25eab6281c07bbd84c3b6dbbf38ef))
* **frontend:** drop dead scanning/clean status-filter options ([8c98111](https://github.com/raslan/parallax/commit/8c981117b5348d915aea96271508aef1ace15b4a))
* **frontend:** force image refetch after quarantine in Content Review ([b6e1006](https://github.com/raslan/parallax/commit/b6e100667cd7261aa953772a7222f9052464f4e8))
* **frontend:** resolve final-review findings in Content Review (422, error handling, memoization, empty-clause state, docs) ([7df44ce](https://github.com/raslan/parallax/commit/7df44ce8a8fff79e57e547b3875aa9e1fd4e5604))
* **frontend:** resolve QueryBuilder theme and interaction review findings ([722a610](https://github.com/raslan/parallax/commit/722a610afa61a59e1af6caabf934615ff3023f07))
* **frontend:** show whole library on Content Review with no filters ([97e0510](https://github.com/raslan/parallax/commit/97e0510a506669fb8a791ed1091550f08a4494f8))
* **frontend:** virtualized grids fill remaining viewport height ([8a79f46](https://github.com/raslan/parallax/commit/8a79f462a89a123986e5fc8bb744d18145ea120d))
* **video:** clear thumbnail-failed marker on every file deletion ([67c2f14](https://github.com/raslan/parallax/commit/67c2f14f670b839973967dc48578eb30ce738979))


### Performance Improvements

* **backend:** parallelize video scan and batch DB writes ([dee5157](https://github.com/raslan/parallax/commit/dee5157c17bcaa45b85dc4e2fe2d596cbb775e4c))

## [1.16.0](https://github.com/raslan/parallax/compare/v1.15.0...v1.16.0) (2026-08-31)


### Features

* add more progress for video stream playback using plyr ([c3a6ce5](https://github.com/raslan/parallax/commit/c3a6ce564312b4685e18c945657670ebe31e49dc))
* add yts-subs support for richer subtitle integration in auto and manual ([8601c2a](https://github.com/raslan/parallax/commit/8601c2abdba42030bfec6da065636d7d698cbb94))
* **frontend:** add VirtualizedGrid windowing component ([4c9488b](https://github.com/raslan/parallax/commit/4c9488b680bb3f7894746a4ae74c29f6bfbe7390))
* update job logic and majorly rework duplicate scanning pipeline for fun ([d3d37dd](https://github.com/raslan/parallax/commit/d3d37ddade5424bdce032cf925b4ccb5ce5ad4ad))


### Bug Fixes

* **backend:** restore user-facing strings and system error messages ([ecd3e28](https://github.com/raslan/parallax/commit/ecd3e287be6309f82147d1fad690db002b484c04))
* **backend:** stop holding a DB connection during thumbnail fetch ([1443d8a](https://github.com/raslan/parallax/commit/1443d8a49b25e6142ad6fc5ce080b29cdaa7e62c))
* **downloads:** separate Clear completed from Clear all, sweep leftover files on delete ([e8d30d4](https://github.com/raslan/parallax/commit/e8d30d4794c95b792ffc66b74d56e0120a70d2c5))
* **files:** raise page_size cap to 10000 to allow fetching a full library in one request ([01afb60](https://github.com/raslan/parallax/commit/01afb6088df693c51eb2aa2dc7207b3d414c9f61))
* **files:** stop clipping last virtualized list row in Files.tsx ([44ba537](https://github.com/raslan/parallax/commit/44ba537855654f4419d052deb5a28fcdcac267a3))
* **frontend:** apply prettier formatting missed by initial format run ([ca0c213](https://github.com/raslan/parallax/commit/ca0c213267307e7e49e6bf11ccf39bbed0cfafc8))
* **frontend:** commit eslint-disable fixes orphaned by concurrent reset ([ff9e12b](https://github.com/raslan/parallax/commit/ff9e12b05ceedd2d02feea421e3eac35ca848144))
* **frontend:** correct stale references in CLAUDE.md ([5c53cc9](https://github.com/raslan/parallax/commit/5c53cc96826a2555f3f4ca99fbbfb0406568919f))
* **frontend:** finish virtualized-grid fix wave, dynamic row height for Downloads ([28ebad9](https://github.com/raslan/parallax/commit/28ebad9b4a6e73e8262e6a14c45654fe75b18288))
* **frontend:** format remaining api.ts file ([07f3e6a](https://github.com/raslan/parallax/commit/07f3e6a4ee5d7c334d7036a9c2c824347c775bf1))
* **frontend:** invalidate virtualizer measurement cache on row-height change ([0337c6e](https://github.com/raslan/parallax/commit/0337c6e12d3ef4750d32a8a6f2ef63d480cf1569))
* **frontend:** resolve remaining lint errors and format violations ([51ea55a](https://github.com/raslan/parallax/commit/51ea55a62f77a3ab8c669bc908b3385187ee4d69))
* **frontend:** resolve remaining virtualized-grid minor findings ([dea0fce](https://github.com/raslan/parallax/commit/dea0fce45a25858891483d41b043ce47cae9c640))
* **frontend:** revert behavior-changing lint fixes to preserve UX ([17529a1](https://github.com/raslan/parallax/commit/17529a1fc4aa33c2a6252ae040c016c66b93f9a4))
* **frontend:** upgrade eslint to 10.x, unpin @eslint/js mismatch ([0a08927](https://github.com/raslan/parallax/commit/0a08927536acfd25b694532fc4de8394d174ca08))
* **lint-staged:** use direct binary paths instead of shell wrapping for correct file scoping ([7b8ba55](https://github.com/raslan/parallax/commit/7b8ba55d2b8244898e5dd04ab829340ab8b68ed0))
* skip check-ignore when no files were added ([bfc7f69](https://github.com/raslan/parallax/commit/bfc7f695002f00fa70c3ae54645a31fac14490bc))
* use --no-index in pre-commit force-add guard ([1a91dda](https://github.com/raslan/parallax/commit/1a91ddabe0a446f27f62d52efc732bd218588245))
* wrap lint-staged commands in sh for proper shell execution ([80d3e70](https://github.com/raslan/parallax/commit/80d3e706551d6043d81c55c4b8982452cb139b12))


### Performance Improvements

* **cleanup:** convert list view from table to div-rows and virtualize both view modes ([8f1f14b](https://github.com/raslan/parallax/commit/8f1f14b51e4fe95e352e0fa662772e3c365e8e58))
* **compress:** virtualize the file grid/list so DOM size no longer scales with library size ([f128185](https://github.com/raslan/parallax/commit/f12818575b65780399956452f9a67a00f4bc5da3))
* **downloads:** fix O(n^2) playlist grouping and virtualize large playlist groups ([82ce03e](https://github.com/raslan/parallax/commit/82ce03e29d8f1e843a5c9139ed47f00be988cfb8))
* **files:** fetch the full flat file list in one request instead of paginating, virtualize the render ([9d2e0dc](https://github.com/raslan/parallax/commit/9d2e0dcdc9514369bc19a03256ac9c5c09baaa96))
* **images:** fetch the full image list in one request instead of paginating, virtualize the grid ([81ca385](https://github.com/raslan/parallax/commit/81ca385c1478bb8a344d192a17491c60bcbc2191))
* **toolbox:** virtualize the file grid/list ([5365ab8](https://github.com/raslan/parallax/commit/5365ab84c4dc9b5198f27509f5f97c001bd2f0fc))

## [1.15.0](https://github.com/raslan/parallax/compare/v1.14.0...v1.15.0) (2026-08-23)


### Features

* improve subtitle parallelism ([1ba3dd4](https://github.com/raslan/parallax/commit/1ba3dd4b1a2c7e5749dd2e578a4d8e3c9fcd2baf))

## [1.14.0](https://github.com/raslan/parallax/compare/v1.13.0...v1.14.0) (2026-08-14)


### Features

* **frontend:** use bulk restore/delete endpoints, not per-item loops ([b232ca5](https://github.com/raslan/parallax/commit/b232ca5ede5b54374393b0f249cae1ee57d3a7b8))
* **live-refresh:** add GET /files/stream and GET /images/stream ([059ed0d](https://github.com/raslan/parallax/commit/059ed0d0a654274ae1c3e80e75ae9a2fee72d5e3))
* **live-refresh:** add updated_at to File and ImageFile ([ce591f4](https://github.com/raslan/parallax/commit/ce591f470473ac64266a6353b1595a09450f7e37))
* **live-refresh:** add useLiveFiles hook and stream URL helpers ([277cb75](https://github.com/raslan/parallax/commit/277cb75606be080b27bac489da2925540fc5ed93))
* **live-refresh:** auto-refetch file grids on any backend change ([4a34ebf](https://github.com/raslan/parallax/commit/4a34ebf5878af34aeb1301a9cd73d0b845d620be))
* **live-refresh:** auto-refetch Files.tsx on any backend change ([c3faa14](https://github.com/raslan/parallax/commit/c3faa14006df1734882c2635f4172bb2b028d4ee))
* **live-refresh:** show stale-results banner on Cleanup and Duplicates ([75c947e](https://github.com/raslan/parallax/commit/75c947e72360c853e4e6586f73cb6316bdb59fb0))
* live-rescan files after restore/compress/toolbox, add bulk endpoints ([c45acac](https://github.com/raslan/parallax/commit/c45acac2caaeacdb9eaf87ae421d3781588ad486))
* **toolbox:** add ffmpeg command builder and channel-loudness detector ([d2fec24](https://github.com/raslan/parallax/commit/d2fec24559e729036853d98957a9fb15b9ad3255))
* **toolbox:** add keyframe-alignment probe for trim ([e807ecc](https://github.com/raslan/parallax/commit/e807ecc492b63b492cfc8cfc07c7d9b5d97feefe))
* **toolbox:** add per-file fix runner and job orchestration ([39f4144](https://github.com/raslan/parallax/commit/39f414455b3565b7fb7dcd1a59093d1cf52d7ce2))
* **toolbox:** add POST /toolbox/start endpoint ([071d5b0](https://github.com/raslan/parallax/commit/071d5b0a68e08bc5a070489aaf409dfb47ff05e4))
* **toolbox:** add Toolbox page ([58d658b](https://github.com/raslan/parallax/commit/58d658b99645f20537d68f4a837a0ff36735e3b3))
* **toolbox:** add toolbox_fix job type ([5c957a2](https://github.com/raslan/parallax/commit/5c957a25f6c315f50830e83609f80dbe4d355f2e))
* **toolbox:** add toolboxApi client ([02fde7d](https://github.com/raslan/parallax/commit/02fde7dae7124d27059ae790afde3f3ac2e5cb0d))
* **toolbox:** collapse tool options into accordions ([70e01d9](https://github.com/raslan/parallax/commit/70e01d9f10136f10209d16f11c027012d82091db))
* **toolbox:** wire up route, nav, job label, and docs ([5f0ae7c](https://github.com/raslan/parallax/commit/5f0ae7cf9d306ca1e0f5277b81274ab62c9abec6))


### Bug Fixes

* **live-refresh:** cache-bust thumbnail urls with scanned_at ([cd8f28f](https://github.com/raslan/parallax/commit/cd8f28fd53c38e46d724bbdf872b0ade967a4188))
* **live-refresh:** generate thumbnail before commit in rescan_file ([e05205a](https://github.com/raslan/parallax/commit/e05205aad45aea35f1a5ce381c685bfa459afe76))
* **live-refresh:** reset stale banner on scan results, not kickoff ([0da6f3c](https://github.com/raslan/parallax/commit/0da6f3cb05a9e7a425f9eca2b31fc6b670d4c29a))
* **live-refresh:** sse keepalive and debounce error refetch ([e487cfd](https://github.com/raslan/parallax/commit/e487cfdbaea481ae49be6943b6b1ac65e773766b))
* **live-refresh:** stop ImageDuplicates auto-refetch discarding selection ([d86c78d](https://github.com/raslan/parallax/commit/d86c78de503af0d7f35559db8952cd8b2dd61e04))
* **live-refresh:** stop spinner flash on Files.tsx auto-refetch ([ba1b55d](https://github.com/raslan/parallax/commit/ba1b55d0c84931b0fcf1b0f207da4a445622ccc1))
* **toolbox:** address trim-keyframe review findings ([edd31f2](https://github.com/raslan/parallax/commit/edd31f202b83036fa61bf039cc0a99f223263f0e))
* **toolbox:** cap channel-detect window and fail loud on error ([0d69910](https://github.com/raslan/parallax/commit/0d69910424c27bc8a978bee6d6291fe753e8e43a))
* **toolbox:** keep subtitle and chapter streams in output ([c1e1828](https://github.com/raslan/parallax/commit/c1e18282fd4b4a52364aa49d823cd5bb6fa4e3c7))
* **toolbox:** prevent trim from destroying media on bad duration ([4e86093](https://github.com/raslan/parallax/commit/4e8609332942785fd65b9282b1b2085aa3108108))
* **toolbox:** re-encode trim when no keyframe is near the cut point ([0f323bc](https://github.com/raslan/parallax/commit/0f323bc4294d43c1ceb42657f677d0ab73e8cfdf))
* **toolbox:** remux to mkv + rebase pts for forced-reencode trims ([bbdc700](https://github.com/raslan/parallax/commit/bbdc7007dd8421e0f37a373bd3c70f528482ae7f))
* **toolbox:** simplify pts-rebase audio handling, dedupe rescan, fix edge cases ([69c5fe8](https://github.com/raslan/parallax/commit/69c5fe8e70ddfba910c0763f26b6d586bbae940e))
* **toolbox:** stop re-encoding audio for sync-offset-only fixes ([71f8b47](https://github.com/raslan/parallax/commit/71f8b47eb658cc6f3ffa5eb07cd3beabc5878a6b))
* **toolbox:** use source-aware codec and primary stream for rotate ([3e9f669](https://github.com/raslan/parallax/commit/3e9f66963c1576d5faa189edf27eb57f1c6e993b))


### Performance Improvements

* **live-refresh:** index sse signature query, run off event loop ([6705012](https://github.com/raslan/parallax/commit/670501277bab10e52ef6b6994ff327286f7ff6c3))
* **toolbox:** use libvpx-vp9's fast preset for forced webm re-encodes ([ff65d8d](https://github.com/raslan/parallax/commit/ff65d8db31ae18a4035dec8bb0b3cae9549a9857))

## [1.13.0](https://github.com/raslan/parallax/compare/v1.12.0...v1.13.0) (2026-08-07)


### Features

* revamp identification and subtitle flows ([db550db](https://github.com/raslan/parallax/commit/db550dbf5031fcbe091544c30e3eb28baaf778f3))
* update subtitle handling and sidebar order ([23ef7f9](https://github.com/raslan/parallax/commit/23ef7f9d2ec3fe0f99cf9c6aedcf94e9d3ee4cdd))

## [1.12.0](https://github.com/raslan/parallax/compare/v1.11.0...v1.12.0) (2026-08-07)


### Features

* add more robust controls for failed or stopped downloads ([2602d5c](https://github.com/raslan/parallax/commit/2602d5c3d460e4c0cfc318a99ac5cf8e45fae148))
* add resizable semaphore support for concurrent download handling ([c603ac3](https://github.com/raslan/parallax/commit/c603ac39b8c24bb60578a52ec6460367fcb495c2))
* more robust jobs support ([0cc5c9a](https://github.com/raslan/parallax/commit/0cc5c9af2c619377888967b95bd8178d80d668ea))
* update and cleanup identify flow ([5de3229](https://github.com/raslan/parallax/commit/5de3229525cf42eebc338b144f671f9fccb6849b))
* update downloader logic ([5f79500](https://github.com/raslan/parallax/commit/5f7950025ce45a072ed9d7414e0ac458a75b633e))

## [1.11.0](https://github.com/raslan/parallax/compare/v1.10.0...v1.11.0) (2026-07-05)


### Features

* update dockerfile deps ([21bedde](https://github.com/raslan/parallax/commit/21beddecb730216e551fa1f32e1c9ff33d8a5e50))

## [1.10.0](https://github.com/raslan/parallax/compare/v1.9.0...v1.10.0) (2026-07-05)


### Features

* updates to subtitle dependencies and downloader logic ([e7d8f97](https://github.com/raslan/parallax/commit/e7d8f975262e9c332e2d1f6d780e4ec328d93773))

## [1.9.0](https://github.com/raslan/parallax/compare/v1.8.1...v1.9.0) (2026-06-23)


### Features

* add tooltip component ([6fac604](https://github.com/raslan/parallax/commit/6fac6044b59042b1c557761308e42391760b535f))
* updates for themes and cleanup ([4ad715c](https://github.com/raslan/parallax/commit/4ad715c724bcbf8f9ec41f8248b105899d0ef067))

## [1.8.1](https://github.com/raslan/parallax/compare/v1.8.0...v1.8.1) (2026-06-07)


### Bug Fixes

* **database:** drop stale FK on jobs.library_id to unblock image library scan jobs ([357a4e3](https://github.com/raslan/parallax/commit/357a4e367076a478965b4b703aad1d1351a66971))
* exclude quarantined images from detections filter, add no-store cache headers, add similarity slider to image duplicates ([afa68b2](https://github.com/raslan/parallax/commit/afa68b23cc5548a1b56efa8df700e00096d88759))

## [1.8.0](https://github.com/raslan/parallax/compare/v1.7.0...v1.8.0) (2026-06-05)


### Features

* **subtitles:** replace opensubtitles.org/podnapisi with subf2m scraper ([07db8fc](https://github.com/raslan/parallax/commit/07db8fc1c380887c4be52c242a7aec3c43f451d9))


### Bug Fixes

* **subtitles:** download one subtitle per language in bulk job ([d3e1d58](https://github.com/raslan/parallax/commit/d3e1d58e9ad7d988784a05e0918d14f12eacd92c))
* **subtitles:** scan reports missing when any requested language absent ([fdbdfa8](https://github.com/raslan/parallax/commit/fdbdfa8c599662ef2e93d9bbb1ffeba1e4b52e8a))
* **subtitles:** skip file only when all requested languages are present ([bd61bed](https://github.com/raslan/parallax/commit/bd61bed05c87975f3479f6b1c900eb81ebb4c235))

## [1.7.0](https://github.com/raslan/parallax/compare/v1.6.0...v1.7.0) (2026-06-05)


### Features

* **frontend:** show build version in sidebar ([f5e5c9b](https://github.com/raslan/parallax/commit/f5e5c9be94770696e4cc25069c4a3e5bf90bcb09))


### Bug Fixes

* **frontend:** add vite/client types for import.meta.env ([55da3ac](https://github.com/raslan/parallax/commit/55da3acbf6fcbd35b49d3a3aa2dce09e4b64467e))

## [1.6.0](https://github.com/raslan/parallax/compare/v1.5.0...v1.6.0) (2026-06-05)


### Features

* **backend:** update scanner logic, watcher, duplicates and CLIP ([7072225](https://github.com/raslan/parallax/commit/70722250bfad192aaff47d34080444a3b7bce838))
* **frontend:** cleanup various issues, update duplicates view, update settings and model manager ([59210fb](https://github.com/raslan/parallax/commit/59210fb9a350a46d37240b70dd1f1d6224942bd9))

## [1.5.0](https://github.com/raslan/parallax/compare/v1.4.1...v1.5.0) (2026-06-04)


### Features

* **gpu:** update to 12.8 base image and manage dependencies ([91ca049](https://github.com/raslan/parallax/commit/91ca0490828c1ce55a4167d577a1314d331e66d0))

## [1.4.1](https://github.com/raslan/parallax/compare/v1.4.0...v1.4.1) (2026-06-04)


### Bug Fixes

* **compress:** rescan properly after compress ([1768208](https://github.com/raslan/parallax/commit/17682082103b5ea4114608edad92caff4f717db2))
* **library:** adjust library persistence behavior ([57f396b](https://github.com/raslan/parallax/commit/57f396bbbd854ad8a708ec7c183925433e651c7a))

## [1.4.0](https://github.com/raslan/parallax/compare/v1.3.0...v1.4.0) (2026-06-03)


### Features

* **downloads:** audio playback support via Plyr audio element ([184bfad](https://github.com/raslan/parallax/commit/184bfadeca03deabb8a8c3d6aeab70d881d0a173))


### Bug Fixes

* **downloads:** capture post-processor destination lines for correct output_path on audio extraction ([20671e6](https://github.com/raslan/parallax/commit/20671e6482e52db2364fad19c8bf799648ad0419))

## [1.3.0](https://github.com/raslan/parallax/compare/v1.2.1...v1.3.0) (2026-06-03)


### Features

* cleanup updates ([19092cd](https://github.com/raslan/parallax/commit/19092cd08144e12c1f6615d0162c54c0523578b6))
* **downloads:** add playlist_id and playlist_title to DownloadItem type ([728ca65](https://github.com/raslan/parallax/commit/728ca65d19d68a3fc28c8fd6fb0194b077e8cb79))
* **downloads:** add source_url column for duplicate detection ([df51994](https://github.com/raslan/parallax/commit/df519949738c898a42f47a7af3411d328046127e))
* **downloads:** expand playlist URLs into per-video Download records at enqueue ([81d1064](https://github.com/raslan/parallax/commit/81d106460eed0bda65acd3fe5fa494a4dc7a119d))
* **downloads:** group playlist videos under collapsible header in queue ([b03ed81](https://github.com/raslan/parallax/commit/b03ed819a9b5c84450921347e854efd199e67d88))
* **downloads:** set and serialize source_url on all Download records ([311af26](https://github.com/raslan/parallax/commit/311af26561f922b3f730d899402a16055ff171ab))
* **downloads:** warn on duplicate URL submission with confirmation dialog ([efecd4a](https://github.com/raslan/parallax/commit/efecd4a922deb482cd1ca5305f6d258d26fee40d))


### Bug Fixes

* **downloads:** concurrent playlist probing, safe makedirs, drop YouTube URL fallback ([7d6209d](https://github.com/raslan/parallax/commit/7d6209d43f2169091e6786d15418d77601b3690d))
* **downloads:** parse ffmpeg time= for trim progress; show pulsing bar when processing ([55c1b39](https://github.com/raslan/parallax/commit/55c1b390d049fde650ab9ed65795b68f4a8a4e2d))
* **downloads:** remove --force-keyframes-at-cuts from trim command ([2399dc4](https://github.com/raslan/parallax/commit/2399dc46a16e7051288ff8343bf879fa7df28a93))

## [1.2.1](https://github.com/raslan/parallax/compare/v1.2.0...v1.2.1) (2026-06-02)


### Bug Fixes

* **landing:** switch og-image to JPEG, add missing width/height/type meta tags ([4986363](https://github.com/raslan/parallax/commit/4986363696018729637cd551b3e1ae136d18bccb))

## [1.2.0](https://github.com/raslan/parallax/compare/v1.1.0...v1.2.0) (2026-06-02)


### Features

* **downloader:** add Download model and init_db registration ([4bcb25e](https://github.com/raslan/parallax/commit/4bcb25e072d6ce15b879cb36390a5e5f1fed877f))
* **downloader:** add stable/nightly channel selector for yt-dlp ([ada1474](https://github.com/raslan/parallax/commit/ada1474a558703a9b0a265dbb837e0fa106e77a6))
* **downloader:** add yt-dlp downloader service ([1e78f69](https://github.com/raslan/parallax/commit/1e78f69a32d5b923e8bf6cdc09047478d037b63e))
* **downloader:** auto-number colliding titles (1)(2) for same-title different URLs ([1ebd92f](https://github.com/raslan/parallax/commit/1ebd92f25a74d7f15c91724718d1aa9e29efb3a7))
* **downloads:** add downloads API router with SSE stream ([ab3ca0c](https://github.com/raslan/parallax/commit/ab3ca0c4e9df944e406a3cc55e69f918c2d90ec2))
* **downloads:** clear vs delete-file actions, badge centering, shift-click confirm ([40e3918](https://github.com/raslan/parallax/commit/40e3918e12c579c0be3945c3772a7580e5f0bbdb))
* **downloads:** cookies paste modal, codec picker, collapsed options preview ([7761305](https://github.com/raslan/parallax/commit/7761305233b1f1ee3506b336655fdd02948923c6))
* **downloads:** expandable errors with version, update button in queue header ([1ac6dd0](https://github.com/raslan/parallax/commit/1ac6dd0ea901c7a59297957a284ce113b2dd04d8))
* **downloads:** extra args textarea, persist in sessionStorage ([ab9859c](https://github.com/raslan/parallax/commit/ab9859cd523c9a0c33d0df816e0f151448433ea5))
* **downloads:** first-class impersonate target selection ([1088976](https://github.com/raslan/parallax/commit/1088976a2624c96fb2e5e0f5421a5eaf603b6e36))
* **downloads:** implement Downloads page UI ([425446e](https://github.com/raslan/parallax/commit/425446ef3f32851dfbe10fd5216ed312615b59cc))
* **downloads:** persist impersonate target and cookies in sessionStorage ([dac5b23](https://github.com/raslan/parallax/commit/dac5b23216680c7376e9e5768bd35bf1e3127510))
* **downloads:** proxy thumbnails, persist history, reap orphaned downloads on startup ([2eb27bc](https://github.com/raslan/parallax/commit/2eb27bcc6624bfeb7b19d6a142ffd3b7cc57b50a))
* **landing:** hero-driven story, per-theme section colors, polish ([2ba846b](https://github.com/raslan/parallax/commit/2ba846be972e9c2d184fa14f9121098e9808e65e))
* **landing:** per-group feature sections with alternating layouts and revised copy ([192d191](https://github.com/raslan/parallax/commit/192d191caa698a51997d753cff1adb2e31aed768))
* **landing:** radical visual redesign with per-section identity and animations ([b21b4a1](https://github.com/raslan/parallax/commit/b21b4a1204bba163d0bfe5ada7a644879c58e0a8))
* **settings:** add download_dir and max_concurrent_downloads keys ([94fa2a6](https://github.com/raslan/parallax/commit/94fa2a618eeece1c402b598e098d6d64260026a5))
* **settings:** add Downloads tab with yt-dlp management ([c7b4332](https://github.com/raslan/parallax/commit/c7b4332543d8c8da5d2140332a33dd3bc9356cc3))
* wire up Downloads page navigation and routing ([3288bb9](https://github.com/raslan/parallax/commit/3288bb9cb0ac14145503a0325e21353fb6c84613))


### Bug Fixes

* add Cache-Control: no-store to identify thumbnail endpoint ([9bc22b0](https://github.com/raslan/parallax/commit/9bc22b09a8b7c8916e830552db25c93bb4800f71))
* **docker:** chmod dist-packages writable for runtime pip installs ([7968892](https://github.com/raslan/parallax/commit/7968892ab6b969619d298c43fb8842afafc3275c))
* **downloader:** add --no-user to pip install to force system-level install ([4b8b7d1](https://github.com/raslan/parallax/commit/4b8b7d1de22d14d5d001a4acb0529fbbdc412387))
* **downloader:** cleanup matches numbered title variants Title (1).ext.part ([2be63e6](https://github.com/raslan/parallax/commit/2be63e6e6f0d27baf5ec3281050dcf8e04b7df06))
* **downloader:** cleanup only matches exact title prefix, not numbered variants ([38cc2fd](https://github.com/raslan/parallax/commit/38cc2fd4250fb8a67d644af4f5e49c17f69213ae))
* **downloader:** correct title sanitization for Linux yt-dlp (only / replaced) ([7eadcad](https://github.com/raslan/parallax/commit/7eadcadfc5aaf965955412ef38096f99d52595da))
* **downloader:** download yt-dlp binary from GitHub instead of pip ([9afc92a](https://github.com/raslan/parallax/commit/9afc92ae9705373678dd350f0ed3c4d6d4898384))
* **downloader:** killpg kills ffmpeg children, cancel works pre-subprocess ([b68242e](https://github.com/raslan/parallax/commit/b68242efba82c2e0850ccacbd4a6e246ac965edd))
* **downloader:** NFC normalize title and filename before prefix match ([44f7cd1](https://github.com/raslan/parallax/commit/44f7cd1667271748bad08a76d56631e8337bbc22))
* **downloader:** prioritise quality over codec in format fallback chain ([2669467](https://github.com/raslan/parallax/commit/266946761ec39dcbc9d574b545399d44c5c532c9))
* **downloader:** scope part cleanup to cancelled download title only ([24437ea](https://github.com/raslan/parallax/commit/24437ea6eae9d326bf27d25b0258bb31486111b0))
* **downloader:** store yt-dlp in DATA_DIR volume, chown /app in Dockerfile ([edd2d9d](https://github.com/raslan/parallax/commit/edd2d9d4db4d7a61fb1fd8556053896464d3d4d7))
* **downloader:** thread safety, cancel detection, unbound guard ([1042c23](https://github.com/raslan/parallax/commit/1042c230b1c1ed213d01fc30e3693a0c0010840a))
* **downloader:** unconditionally delete all .part/.ytdl in output dir on cancel ([64ea145](https://github.com/raslan/parallax/commit/64ea145eeadd2f088ef18e0a674835dc3e9a709b))
* **downloader:** use --break-system-packages for pip install in container ([ddc7053](https://github.com/raslan/parallax/commit/ddc7053a9244baa6678826f60420bb2412f3d1fc))
* **downloader:** use yt-dlp_linux binary which includes curl-cffi ([896059a](https://github.com/raslan/parallax/commit/896059ac8e6237b244c93255ab21f29edbaed76e))
* **downloads:** always apply settings download_dir on page load ([db1f4e6](https://github.com/raslan/parallax/commit/db1f4e6941b2c8cbc5492900f5d5cdebdf696761))
* **downloads:** clean up .part files on cancel, improve collapsed options layout ([55bc1ab](https://github.com/raslan/parallax/commit/55bc1ab71614475603d487829dfa1792e9618828))
* **downloads:** cleanup part files in cancel route before record deletion ([52ad470](https://github.com/raslan/parallax/commit/52ad470fbe9d09ce0b30f699e5a78c1014b94537))
* **downloads:** compile error, metadata prefetch, install timeout, purge integration ([8bf1884](https://github.com/raslan/parallax/commit/8bf1884500ae24836423d9568d5c46b3a26f27fe))
* **downloads:** default dir /media/downloads, disable fetch cache for settings ([2df3db3](https://github.com/raslan/parallax/commit/2df3db3ea4ab8a15d4ccd1a73dd8708f6fbecb6d))
* **downloads:** DELETE removes record for all download states ([8a62e81](https://github.com/raslan/parallax/commit/8a62e81cefb4aee50f051b0c82acbd6139057466))
* **downloads:** remove invalid --no-download flag, show delete for all completed ([41ac7fa](https://github.com/raslan/parallax/commit/41ac7faccd9e6dfe3eb93d0db4f03dea83e80143))
* **downloads:** SSE leak, banner link, consolidate remove handler ([b11e7e5](https://github.com/raslan/parallax/commit/b11e7e5fe19d038747e00b4831868c945d88e6a6))
* **downloads:** title-based part cleanup, remove codec from collapsed panel ([0e2daad](https://github.com/raslan/parallax/commit/0e2daad8b8001fa56192d5d8d0b0578b3e2420f4))
* **settings:** add missing Save button to Downloads tab ([26af403](https://github.com/raslan/parallax/commit/26af40373668e24a3d6f1ad3779707f325112581))
* **settings:** remove duplicate SaveButton from Downloads tab ([9dc4fe0](https://github.com/raslan/parallax/commit/9dc4fe0ae694d034921c48d5fd7e080d331bf2c2))
* use Cache-Control: no-store on all thumbnail endpoints to prevent stale cache ([2367bca](https://github.com/raslan/parallax/commit/2367bca52b0a363270cf1c9ebc2b178410825df7))


### Reverts

* **docker:** remove unnecessary chown, volume handles ownership ([8d5ecfc](https://github.com/raslan/parallax/commit/8d5ecfc0665d339e2ec83144026d9ca58272866a))

## [1.1.0](https://github.com/raslan/parallax/compare/v1.0.0...v1.1.0) (2026-06-02)


### Features

* add filename search to Files, Compress, and Images pages ([11e1290](https://github.com/raslan/parallax/commit/11e1290d8d1be69eca2ded5d30bf370347e9d1c6))
* **ui:** themes, bulk actions, settings improvements ([fdff912](https://github.com/raslan/parallax/commit/fdff9123ad933105d3c36a0f3a21e0a499791ca3))

## [1.0.0](https://github.com/raslan/parallax/compare/v0.13.0...v1.0.0) (2026-06-01)


### ⚠ BREAKING CHANGES

* refactors for v1.0

### Features

* ask about leftover dirs when deleting a library ([86a9b9d](https://github.com/raslan/parallax/commit/86a9b9df611d633696c42fce6fec14146bcfd750))
* **compress:** add library-integrated compression page ([d37737f](https://github.com/raslan/parallax/commit/d37737ffc54db7711534efb823263cfc0d326900))
* refactors for v1.0 ([34d636e](https://github.com/raslan/parallax/commit/34d636e187f0ea2a4ebbc7da485ad5b0776d2542))
* **watcher:** incremental auto-rescan on filesystem changes ([41da0ec](https://github.com/raslan/parallax/commit/41da0ecb51fbffc998233b25872aaa2cfdcb23b4))
* **watcher:** incremental auto-rescan on filesystem changes ([41da0ec](https://github.com/raslan/parallax/commit/41da0ecb51fbffc998233b25872aaa2cfdcb23b4))


### Bug Fixes

* **compress:** handle negative savings estimate and NaN in formatSize ([84ceeda](https://github.com/raslan/parallax/commit/84ceeda2dad19d3c5901038e5c43c1367c93dc08))
* **libraries:** delete VideoDetection + thumbnails + schedules on library remove ([8d86dd7](https://github.com/raslan/parallax/commit/8d86dd70855278b1bc45cbf5e40f3525168f9e87))

## [0.13.0](https://github.com/raslan/parallax/compare/v0.12.0...v0.13.0) (2026-05-30)


### Features

* add Windows section to landing page with NVIDIA/CPU compose snippets ([3585c68](https://github.com/raslan/parallax/commit/3585c683f8a8c28f8059aba0875c650e5d7ce14c))


### Bug Fixes

* cap duplicate card max-width so small groups don't stretch too wide ([ffa0b39](https://github.com/raslan/parallax/commit/ffa0b391c18d1eaa009c797a4cbdbbb5ca414e76))
* exclude quarantined images from general list endpoint by default ([d37b140](https://github.com/raslan/parallax/commit/d37b140a6d16e8a02ab7277115055bcb88d55444))
* image duplicate cards flex full-width to match video duplicates ([4ae98b3](https://github.com/raslan/parallax/commit/4ae98b3e84cd9e1c698d17cc89e3f7803e353751))

## [0.12.0](https://github.com/raslan/parallax/compare/v0.11.0...v0.12.0) (2026-05-30)


### Features

* add Tools sidebar section, move Identify, stub Subtitles page ([8ddb72a](https://github.com/raslan/parallax/commit/8ddb72a33bdf4dcde5b67517f952bb76b2b331b0))
* add Vercel landing page with auto-build from README ([7b04311](https://github.com/raslan/parallax/commit/7b043117311a905841d5ee2df68dd024051a151f))
* editorial landing page redesign (Playfair Display, Vercel-style black/white, purple accents) ([7155df0](https://github.com/raslan/parallax/commit/7155df0c22cd739cc96a8b7fbdadae5c93104257))
* favicon, OG meta tags, Twitter card, color refresh, remove nav get-started button ([43d4fca](https://github.com/raslan/parallax/commit/43d4fcaaadf8ef9dca0566fe0d36182cd91cca1b))
* language picker on subtitles page, subtitle settings tab ([8f63f3a](https://github.com/raslan/parallax/commit/8f63f3aa10f6410268944e9707b7c2860e457249))
* subtitle download backend — subliminal service, API router, settings keys ([4cffdae](https://github.com/raslan/parallax/commit/4cffdaeaf7ace29cb06b9e4e4e3e769fcea1eb59))
* subtitle feature — OpenSubtitles.org XMLRPC, manual search dialog, settings refinements ([9210b71](https://github.com/raslan/parallax/commit/9210b71ff809053cc2a2a0c36d2048ca1e11074a))
* subtitles page — scan directory, file tree with status, download job progress ([926d931](https://github.com/raslan/parallax/commit/926d93155791ddb317caceaeddd28666e436ae78))


### Bug Fixes

* copy og-image.png into dist/ so Vercel serves it ([77d1679](https://github.com/raslan/parallax/commit/77d16797eb0d8b3c5d1ed857289a5d0248b3c707))
* eliminate horizontal scroll on mobile in deploy section ([69707ef](https://github.com/raslan/parallax/commit/69707efda1f91d75a47e57bd595faeb62322c85c))
* landing page parser and real logo SVG ([9a7c33a](https://github.com/raslan/parallax/commit/9a7c33aff35363a5aa8981a180b67eaadb842c02))
* make landing page responsive on mobile ([05981e3](https://github.com/raslan/parallax/commit/05981e33bb8c4e01a87a541ed30b102f8ee37a85))

## [0.11.0](https://github.com/raslan/parallax/compare/v0.10.4...v0.11.0) (2026-05-29)


### Features

* add CLIP ViT-L/14@336px model option ([9ea8645](https://github.com/raslan/parallax/commit/9ea8645ccf57c69d16d913037fbcb84257f1d2bf))
* add clip_model and nudenet_model to settings API ([80c469a](https://github.com/raslan/parallax/commit/80c469aa5b1f07d36c0b1b7746828ce98e0ce346))
* add image analyzer service (NudeNet + SigLIP ONNX) ([3a6368d](https://github.com/raslan/parallax/commit/3a6368dc9a5f7af93a0e3e5313b363a96c415a11))
* add image analyzer service (NudeNet + SigLIP ONNX) ([9e2cefd](https://github.com/raslan/parallax/commit/9e2cefd9a151a092da0b787bc0be81a1325a13b5))
* add Image and ImageDetection DB models ([0bcd539](https://github.com/raslan/parallax/commit/0bcd53989f226b0ae5a3f096955b18a8c6863cf2))
* add image API types and client functions ([1c10008](https://github.com/raslan/parallax/commit/1c10008d321c86465f954f071f951f99c4f18b0e))
* add image duplicates service ([1983681](https://github.com/raslan/parallax/commit/198368158fb80f1e06d01f3ebffd2dd38cdc6da5))
* add image libraries and images API routers ([c449b03](https://github.com/raslan/parallax/commit/c449b038482bbbec1a2093df31e5d54bae90a405))
* add image scanner service ([faa61d3](https://github.com/raslan/parallax/commit/faa61d3c61156df3e8547a971067c65f517bd917))
* add image scanner service ([6f86f83](https://github.com/raslan/parallax/commit/6f86f830a971126d3f65f65aafa5b4d1f373d910))
* add image section pages and wire routes ([4d80afb](https://github.com/raslan/parallax/commit/4d80afbaeef5319d3e3af7a303bb53eb9458d757))
* add IMAGE_SCAN job type and image Pydantic schemas ([3743e19](https://github.com/raslan/parallax/commit/3743e19ccc7f79a8a89f897c419ba13d3b4ff030))
* add ImageLibrary DB model ([c7372c9](https://github.com/raslan/parallax/commit/c7372c9d7216ea79d9f842aa18f7203ca99c6aba))
* add invert option to CLIP semantic search ([b2e30ed](https://github.com/raslan/parallax/commit/b2e30ed1c133e6ebaa0d4bc11be223988a5f6393))
* add model registry and download service ([96ff7a2](https://github.com/raslan/parallax/commit/96ff7a2d1dfe9a71e0bf40b5c42bdf1a1b09abe2))
* add MODEL_DOWNLOAD job type and models API router ([61c35d5](https://github.com/raslan/parallax/commit/61c35d5f174976d282520b8e26d28188bc33a87a))
* add ModelInfo type and modelsApi to frontend api.ts, update settings types ([981f189](https://github.com/raslan/parallax/commit/981f18905752e711ebe5bc2dc61b32705370eb0e))
* add sort by extension in Files view ([7f18b75](https://github.com/raslan/parallax/commit/7f18b7580e4b2e44085d8cbb41e0bb936a7794d2))
* AI Models card in Settings with download/delete/activate per model ([f549d9d](https://github.com/raslan/parallax/commit/f549d9db2af1c823f06cf1e7c8d6eb10e5982e9e))
* click-to-preview with always-visible checkbox on image cards ([88e4a2c](https://github.com/raslan/parallax/commit/88e4a2ccbc1e5a057a94b3aa2731640be1c94610))
* CLIP semantic search + NudeNet detection for video files ([05acb91](https://github.com/raslan/parallax/commit/05acb919bd38d8b10950fb32c08410b4bdac36bf))
* collapsible sidebar sections with localStorage persistence ([5c660dd](https://github.com/raslan/parallax/commit/5c660ddd6123d74cd673bcacbd31016d26ec2f4a))
* content review — enable toggles, AND/OR combine mode, invert detection ([ed265b0](https://github.com/raslan/parallax/commit/ed265b044c29d483bcd42a035e5a6b6fd578f230))
* default RUNTIME=cuda in docker-compose for nvidia GPU ([ddff007](https://github.com/raslan/parallax/commit/ddff0073e21eff9be40034c51801ed03f59ae12e))
* image library — CLIP/NudeNet search, content review, quarantine, model management ([9e4c30e](https://github.com/raslan/parallax/commit/9e4c30ea0e41c8e74a488ecc016fbaa1a02980c9))
* min_score slider in ContentReview semantic search panel ([ee419a4](https://github.com/raslan/parallax/commit/ee419a4dfb3f1d88e9c0df3518ddae55df532d12))
* multi-select batch transcoding in Files view ([cadbc2f](https://github.com/raslan/parallax/commit/cadbc2fed2b32cbd0b1312ca9cde01d7e3a0b545))
* per-model session caching in image_analyzer — dict keyed by model_id ([5c0e20f](https://github.com/raslan/parallax/commit/5c0e20f3b1b69e40e191fc288f510b98e94ab68f))
* pHash duplicate detection, filename filter, and scan improvements ([4bab9b5](https://github.com/raslan/parallax/commit/4bab9b59e92972e937131db7aad0ed707a8caca6))
* register image API routers and add IMAGE_SCAN job label ([0c361b2](https://github.com/raslan/parallax/commit/0c361b25e937ccdab4107355b7330beb33609b60))
* rename siglip_embedding→clip_embedding, add reset+rescan, run_siglip→run_clip ([7fd6bf0](https://github.com/raslan/parallax/commit/7fd6bf03804d7a47bf67b0ef7ebbfb2940a91423))
* replace native video element with Plyr player ([a42add7](https://github.com/raslan/parallax/commit/a42add764072ba616e52c3e91662b57ae89e52d4))
* restructure sidebar into VIDEOS / IMAGES sections ([b9d7b1f](https://github.com/raslan/parallax/commit/b9d7b1ff7b0aeea254016540b2dd630309e698a1))
* scan batching, persistent keyframes, AI filter improvements ([f31f073](https://github.com/raslan/parallax/commit/f31f073fcb0bc79f28eb7785713117da189a54ac))
* show inline download progress in Settings AI Models card ([e9a4cea](https://github.com/raslan/parallax/commit/e9a4cea8daec0ef469c3a3de372186acaa307d47))
* wire clip_model and nudenet_model settings into scanner and search ([20f5832](https://github.com/raslan/parallax/commit/20f5832724f351e3a3e20e7f6bfe1fc6f2c521e8))


### Bug Fixes

* add extension to browse sort keys in libraries endpoint ([7e48272](https://github.com/raslan/parallax/commit/7e482724d27064a51bf42e73b081bbf5142f0678))
* add migration for files.extension column ([4a1b5ce](https://github.com/raslan/parallax/commit/4a1b5cee096bf4d40b6b0e42ce0ae2801aaecc66))
* add sentencepiece dependency required by SiglipTokenizer ([a3dea92](https://github.com/raslan/parallax/commit/a3dea9229a6ca5b09350449e508348c3ab19b196))
* address post-review issues in image library implementation ([56153ee](https://github.com/raslan/parallax/commit/56153eefc22fcc278831962f6a5a58fe5cfa3698))
* batched count query and per-library scan lock in image_libraries API ([5800f27](https://github.com/raslan/parallax/commit/5800f27d13733af956d4b0ea4ec2e16892d47370))
* cache NudeDetector objects directly so 640m gets correct 640x640 input size ([5ed827a](https://github.com/raslan/parallax/commit/5ed827aface7189c77d775d270b953bffe37c35d))
* cache nudenet session per scan, release all GPU sessions when scan completes ([5a85483](https://github.com/raslan/parallax/commit/5a85483f031feb4ed756cf68a86f28f24e9d4fa5))
* correct NudeNet 640m download URL and add content validation ([dde99e1](https://github.com/raslan/parallax/commit/dde99e184a449df05e80893b21db7ced3b0fc51f))
* correct NudeNet key (class not label), use SigLIP pooler_output for embeddings ([4dec8fd](https://github.com/raslan/parallax/commit/4dec8fd36c352ccdb576333aadcfaa60cb215da0))
* correct nvidia/cuda base image tag to 12.9.2-cudnn-runtime-ubuntu22.04 ([78a0830](https://github.com/raslan/parallax/commit/78a0830e6d39df8e2206bd907b43877cf66bd6b0))
* download vision_model.onnx (vision-only encoder) instead of model.onnx (full cross-modal) ([c53de78](https://github.com/raslan/parallax/commit/c53de784472bdcdf43c06d9296812740eed09db7))
* force GPU providers for NudeNet session, consolidate provider list to constant ([4cd07d7](https://github.com/raslan/parallax/commit/4cd07d746c6ee87c311f6b725b874d8111342567))
* image_analyzer — return session inside lock, atomic release, guard NUDENET_MODELS lookup ([d30f9ba](https://github.com/raslan/parallax/commit/d30f9baa5daec2ca13dd1456b4417fbb5a4c5f87))
* install libcublas-12-9 in cuda stage (not included in runtime image) ([027e181](https://github.com/raslan/parallax/commit/027e1811760f8b8b1eb06c2cfdee4c798c56be50))
* install onnxruntime variant after requirements.txt to prevent nudenet overwriting gpu build ([3e9a98e](https://github.com/raslan/parallax/commit/3e9a98e37008e0351254563af4500e7ac653f852))
* monkeypatch MODELS_DIR directly to avoid app.database import caching in tests ([2b4a305](https://github.com/raslan/parallax/commit/2b4a305e132efb2fc16748e0fc703fce6dac9e5b))
* multi-runtime Docker builds, cascade image library delete, UI consistency ([ae3d060](https://github.com/raslan/parallax/commit/ae3d06038a1fe983353013cae41e74d034801904))
* pass RUNTIME build arg via env var in docker-compose ([5fcd992](https://github.com/raslan/parallax/commit/5fcd992c08054f2382aa86b85017caf80b49a131))
* re-encode audio to AAC when converting WMV/AVI/WebM to MKV ([68abfb3](https://github.com/raslan/parallax/commit/68abfb3671090236a3c223cf7f87791bdde161f0))
* remove premature image model import from init_db ([742e017](https://github.com/raslan/parallax/commit/742e0176611cd49f546d5ff07613653191be1c29))
* set DEBIAN_FRONTEND=noninteractive to suppress tzdata prompt in gpu stages ([3f64745](https://github.com/raslan/parallax/commit/3f64745a2975ae24725dedaf52f7e5361a1d4487))
* set HF_HOME to data volume so HuggingFace cache is writable as non-root user ([c8ea10f](https://github.com/raslan/parallax/commit/c8ea10f069f5697cbd9769517d294b32259d3437))
* settings PATCH — optional fields, targeted release_sessions, 422 for undownloaded model ([8f7c778](https://github.com/raslan/parallax/commit/8f7c778ab4bbca183ce2854b02029d9e4a451f22))
* switch from SigLIP to CLIP ViT-B/32 for image search embeddings ([07e5f81](https://github.com/raslan/parallax/commit/07e5f819fa03a4c96fe9dcb2aadd66f2490f52dd))
* thread-safe lazy init and narrow EXIF exception in image_analyzer ([121fff8](https://github.com/raslan/parallax/commit/121fff87f60824d95e15ab8cb1a07ac91ad02154))
* update UI label from SigLIP to CLIP ([482236b](https://github.com/raslan/parallax/commit/482236b8c0c3572670de833c4b9d487a5535d944))
* use cuda 12.4 base image — driver 550.x doesn't support 12.9 forward compat on consumer GPUs ([4b8e8a6](https://github.com/raslan/parallax/commit/4b8e8a6080ce06ddcee02e5694df3eaff2d038a7))
* use transaction rollback pattern in db fixture, add pytest-mock ([75cf4ec](https://github.com/raslan/parallax/commit/75cf4ecf1b49c40342ff34c3c7468c382297de44))

## [Unreleased]

### Bug Fixes

- Re-encode audio to AAC when converting WMV/AVI/WebM to MKV
- Add migration for files.extension column
- Add extension to browse sort keys in libraries endpoint
- Use transaction rollback pattern in db fixture, add pytest-mock
- Remove premature image model import from init_db
- Thread-safe lazy init and narrow EXIF exception in image_analyzer
- Batched count query and per-library scan lock in image_libraries API
- Address post-review issues in image library implementation
- Multi-runtime Docker builds, cascade image library delete, UI consistency
- Pass RUNTIME build arg via env var in docker-compose
- Correct nvidia/cuda base image tag to 12.9.2-cudnn-runtime-ubuntu22.04
- Set DEBIAN_FRONTEND=noninteractive to suppress tzdata prompt in gpu stages
- Install libcublas-12-9 in cuda stage (not included in runtime image)
- Install onnxruntime variant after requirements.txt to prevent inappropriate_model overwriting gpu build
- Force GPU providers for inappropriate content model session, consolidate provider list to constant
- Use cuda 12.4 base image — driver 550.x doesn't support 12.9 forward compat on consumer GPUs
- Cache inappropriate_model session per scan, release all GPU sessions when scan completes
- Add sentencepiece dependency required by SiglipTokenizer
- Download vision_model.onnx (vision-only encoder) instead of model.onnx (full cross-modal)
- Correct inappropriate content model key (class not label), use SigLIP pooler_output for embeddings
- Switch from SigLIP to CLIP ViT-B/32 for image search embeddings
- Update UI label from SigLIP to CLIP
- Settings PATCH — optional fields, targeted release_sessions, 422 for undownloaded model
- Image_analyzer — return session inside lock, atomic release, guard INAPPROPRIATE_MODELS lookup
- Monkeypatch MODELS_DIR directly to avoid app.database import caching in tests
- Cache NudeDetector objects directly so 640m gets correct 640x640 input size
- Set HF_HOME to data volume so HuggingFace cache is writable as non-root user
- Correct inappropriate content model 640m download URL and add content validation

### Chores

- Add test infrastructure and image ML dependencies
- Gitignore test_images.db
- Merge feature/scan-batching into main

### Documentation

- Add image library management design spec
- Update changelog
- Replace inappropriate content model name with 'inappropriate content' in docs

### Features

- Multi-select batch transcoding in Files view
- Add sort by extension in Files view
- Default RUNTIME=cuda in docker-compose for nvidia GPU
- Add ImageLibrary DB model
- Add Image and ImageDetection DB models
- Add IMAGE_SCAN job type and image Pydantic schemas
- Add image analyzer service (inappropriate content model + SigLIP ONNX)
- Add image analyzer service (inappropriate content model + SigLIP ONNX)
- Add image scanner service
- Add image scanner service
- Add image duplicates service
- Add image libraries and images API routers
- Register image API routers and add IMAGE_SCAN job label
- Restructure sidebar into VIDEOS / IMAGES sections
- Add image API types and client functions
- Add image section pages and wire routes
- Content review — enable toggles, AND/OR combine mode, invert detection
- Add invert option to CLIP semantic search
- Click-to-preview with always-visible checkbox on image cards
- Add model registry and download service
- Add MODEL_DOWNLOAD job type and models API router
- Add clip_model and inappropriate_model_model to settings API
- Per-model session caching in image_analyzer — dict keyed by model_id
- Wire clip_model and inappropriate_model_model settings into scanner and search
- Add ModelInfo type and modelsApi to frontend api.ts, update settings types
- AI Models card in Settings with download/delete/activate per model
- Min_score slider in ContentReview semantic search panel
- Rename siglip_embedding→clip_embedding, add reset+rescan, run_siglip→run_clip
- Image library — CLIP/inappropriate content model search, content review, quarantine, model management
- Show inline download progress in Settings AI Models card
- Collapsible sidebar sections with localStorage persistence
- Add CLIP ViT-L/14@336px model option
- Replace native video element with Plyr player
- CLIP semantic search + inappropriate content model detection for video files
- Scan batching, persistent keyframes, AI filter improvements
- PHash duplicate detection, filename filter, and scan improvements

### Refactor

- Make play-on-click the default, gate multi-select behind Transcode toggle
- Derive onnxruntime package from RUNTIME arg, no user input needed

## [0.10.4] - 2026-05-19

### Bug Fixes

- Move unmatched files to Unmatched/ instead of leaving them in place
- Save all settings to DB before runtime update so TMDB key persists

### Chores

- **main:** Release 0.10.4
- **main:** Release 0.10.4

## [0.10.3] - 2026-05-19

### Bug Fixes

- Scan video files recursively to support pre-structured season folders

### Chores

- **main:** Release 0.10.3
- **main:** Release 0.10.3

## [0.10.2] - 2026-05-19

### Bug Fixes

- Remove stray closing brace from index.css

### Chores

- **main:** Release 0.10.2
- **main:** Release 0.10.2

## [0.10.1] - 2026-05-19

### Bug Fixes

- Remove Rose / Infrared theme

### Chores

- **main:** Release 0.10.1
- **main:** Release 0.10.1

### Ci

- Inline docker publish into release-please workflow

## [0.10.0] - 2026-05-19

### Chores

- **main:** Release 0.10.0
- **main:** Release 0.10.0

### Features

- Add Rose / Infrared theme option

### Ci

- Trigger docker publish on release published instead of tag push

## [0.9.0] - 2026-05-19

### Bug Fixes

- Enable cross-season drag-and-drop in file matcher

### Chores

- Add release-please for automated semantic versioning
- Ignore CLAUDE.md in all subdirectories
- Ignore .worktrees directory
- Add requests dependency
- Add dnd-kit dependencies
- Remove parallel season fetching, use search response data only
- **main:** Release 0.9.0
- **main:** Release 0.9.0

### Documentation

- Add README

### Features

- Add TMDB API key to settings
- TMDB service with search and season endpoints
- Renamer service with Plex/Jellyfin filename generation
- Identify API router with search, preview, and apply endpoints
- Identify wizard page, FileMatcher component, and sidebar navigation
- Extract DirPicker to shared component, use in Identify page
- Poster grid for search results with season count for TV shows
- Auto-load episodes on show select, season input triggers reload
- Load all seasons/episodes at once, files sorted into season subfolders
- Thumbnails and per-season accordions in file matcher

## [0.8.1] - 2026-05-19

### Chores

- Add CLAUDE.md and docs/ to .gitignore
- Add GHCR publish workflow on version tags

### Documentation

- Update changelog for v0.8.0

## [0.8.0] - 2026-05-19

### Documentation

- Update changelog for v0.7.0

### Features

- Cleanup sort, sub-library split, auto-scan on library creation

## [0.7.0] - 2026-05-19

### Bug Fixes

- Restore correctly removes transcoded file when extension changed
- Restored files reset to unknown, not corrupt
- Remove redundant Content-Type header in findDuplicates
- Guard against all-criteria-false on backend; add poll timeout on frontend
- Stop active poll when switching libraries on Duplicates page
- Track total_files and progress during duplicate scan
- Track progress per pHash file extraction, not per size group
- Persist criteria to localStorage, suppress ready-state flicker on remount
- Sort by duration before clustering so grouping is deterministic
- Set processed_files on completion; widen duration tolerance to ±2s
- Thumbnail no-cache header; add filesystem directory browse endpoint

### Chores

- Ignore .superpowers/ directory

### Documentation

- Add duplicate criteria selection design spec
- Add duplicate criteria selection implementation plan
- Update CLAUDE.md capabilities for v0.7.0
- Add duplicate job records implementation plan

### Features

- Add use_size/use_duration/use_phash params to find_duplicates
- Accept duplicate criteria flags in find-duplicates endpoint
- Add DuplicateCriteria interface and update findDuplicates signature
- Add match criteria checkboxes to Duplicates page
- Add JobType.DUPLICATES and give find_duplicates a job lifecycle
- Create Job record for duplicate scans, add in-progress guard
- Add Duplicate scan label to Jobs page type map
- Resume duplicate scan polling on page remount
- Duplicate scan job records, progress tracking, and criteria selection
- UI improvements — dir picker, remove dashboard, page labels, cleanup

### Remove

- Demo corrupt-library feature
- Delete corruptor.py service file

## [0.6.0] - 2026-05-18

### Bug Fixes

- Add font-mono to bitrate span in Duplicates FilePanel
- Resolve final review issues — FOWT, dead import, label consistency, StatusDot color
- Surface per-file transcode errors in job logs and job.error
- Remux incompatible containers (webm/flv/avi) to mkv on transcode

### Documentation

- Add Parallax rebrand design spec
- Add Parallax rebrand implementation plan
- Update CLAUDE.md and CHANGELOG for Parallax v0.6.0

### Features

- Add three-theme CSS custom property system (violet/cyan/amber)
- Add ThemeProvider with localStorage persistence
- Wire ThemeProvider and update title/favicon to Parallax
- Add ParallaxLogo, SectionHeader, StatPanel, StatusDot components
- Rebrand sidebar — Parallax wordmark and P lettermark logo
- Retrofit Dashboard with Parallax design language
- Add Appearance theme picker to Settings
- Apply Parallax design language to Libraries, Files, Duplicates, Cleanup
- Apply Parallax design language to Jobs and Originals

### Refactor

- Extract shared CSS vars (destructive, radius) from theme blocks

## [0.5.0] - 2026-05-18

### Bug Fixes

- **queue:** Scan and check jobs silently dropped after queue rewrite
- Close DB session early, remove dead code, add ffmpeg timeout in duplicates service
- Stop duplicate scan polling on server errors and before re-scan
- Use useEffect for library loading in Cleanup page
- Avoid filename collision when moving files to _originals/ in cleanup delete

### Chores

- Add script to generate corrupt test videos
- Add imagehash and Pillow for perceptual hashing
- Add one-click corrupt button and improve corruption simulation

### Documentation

- Update changelog for v0.4.0
- Add CLAUDE.md files with project guidelines
- Add duplicate video detection design spec
- Add duplicate detection implementation plan
- Add cleanup page design spec
- Update changelog for v0.5.0

### Features

- Add duplicate detection schemas
- Implement duplicate detection service with pHash pipeline
- Add duplicate detection and deletion endpoints
- Add duplicate detection API types and calls
- Add Duplicates page
- Wire up Duplicates page route and nav item
- Add file_width, file_height, file_fps, file_date columns to files table
- Expand ffprobe call and populate file_width, file_height, file_fps, file_date during scan
- Expose file_width, file_height, file_fps, file_date in FileRead schema
- Add GET and DELETE /libraries/{id}/cleanup endpoints
- Add CleanupParams, VideoFile new fields, cleanup API calls, formatUnixDate
- Add Cleanup page with filter panel and results table
- Wire up Cleanup page route and nav item
- Video playback and grid/list view toggle on all library screens

### Styling

- Normalize column alignment in File model
- Clean up scanner field assignments and file_date logic
- Remove redundant undefined check in formatUnixDate

## [0.4.0] - 2026-05-09

### Bug Fixes

- Prevent duplicate jobs, cancel race condition, and enforce scan-before-check
- Stop jobs when library is deleted, check cancel before slow loops
- Cancellable corruption checks, skip _originals on scan, queue multiple transcodes
- Exclude null muxer lines from corruption detection

### Chores

- Initial project setup with Docker and gitignore
- Add .dockerignore
- Add git-cliff config for changelog generation

### Documentation

- Add initial CHANGELOG.md generated by git-cliff
- Update changelog for v0.3.0

### Features

- **backend:** Phase 1 — FastAPI skeleton with SQLAlchemy models
- **frontend:** Phase 1 — React/Vite/shadcn/Tailwind scaffold
- Phase 3 — corruption scanning with asyncio queue and SSE progress
- Phase 4 — transcode corrupt files with encoder detection and preset picker
- Corruption detail display and richer job progress
- Codec detection, constrained CRF, and job queue overhaul
- Refract branding, violet theme, and dashboard redesign
- Originals management — browse, restore, and delete backups
- File sorting by name, size, duration, and bitrate
