export const example4Family = 'shared-exemplo4-069';
export const standard106 = 'shared-layout-069-r106';

export function isExample4(project) {
  const id = project?.visual_model?.id;
  return id === example4Family || id === standard106;
}
