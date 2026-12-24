# vh-directory

The projects on [vibehyper.media](https://vibehyper.media/), a home for open-source htmx 4 projects. Add yours here.

## Add your project

### The short way

[Open an issue](https://github.com/ironystock/vh-directory/issues/new?template=add-a-project.yml) with a link to your project. We write the rest.

### The full way

Send a pull request that adds one folder, `projects/<slug>/`. Start from a copy of [projects/hyperplot](projects/hyperplot). A folder holds:

- `project.json`: what the site shows. The fields are below.
- its icon, if it has one: `icon.png`, 512 by 512 pixels and 256 KB at most, or `icon.svg`, square, made of shapes, colors and gradients, 16 KB at most.

Run `node check.mjs` before you send it. It needs Node 22 and nothing else, and it lists every problem it finds.

Change only your own folder. We add your project to the list on this page when we merge.

A demo that runs on the site is worked out with us in the pull request, and its code is kept in this repository and loads nothing from elsewhere.

| Field | | What to write |
| --- | --- | --- |
| `slug` | required | The name of the folder: a-z, 0-9 and hyphens. |
| `name` | required | Your project's name, as you write it. |
| `does` | required | What it does, in one sentence of 50 characters or fewer. |
| `repo` | required | Its public repository, on GitHub, GitLab or Codeberg. |
| `site` | optional | Its own site. |
| `language` | required | The language most of it is written in. |
| `license` | required | Its [SPDX identifier](https://spdx.org/licenses/), such as `MIT`. |
| `status` | optional | `Pre-release` or `Experimental`. Leave it out if it is neither. |
| `maintainers` | required | The GitHub handles of the people who look after it. |
| `lines` | required | A few lines of its own code, up to 8. People see these when there is no demo. |
| `copy` | optional | The tags people copy to use it, up to 8 lines. |

Keep the `$schema` line. It lets your editor check the file as you type.

## What gets in

- It is made for htmx 4.
- It is open source: a public repository with an open-source license.
- It is real: people can use it today.
- Vibed is fine. Abandoned is not: somebody answers the issues.

## What happens then

We look at your project and ask our questions in the issue or the pull request. If it fits, we merge its folder and put it on vibehyper.media.

To change your project later, send a pull request that edits its folder.

## Projects

- **hyperplot**: Live charts your server draws. [Site](https://hyperplot.vibehyper.media/), [code](https://github.com/ironystock/hyperplot)
- **handrail**: Lets agents use the same page you do. [Site](https://handrail.vibehyper.media/), [code](https://github.com/ironystock/handrail)

## License

[MIT](LICENSE). Names and icons stay their owners'.

disclaimer: we are an independent, community-driven site, and not affiliated with the htmx project and their horse-headed ceo
