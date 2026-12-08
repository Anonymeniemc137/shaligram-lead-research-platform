import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/form-controls";

type CaseStudy = {
  id?: string;
  project_name: string;
  client_industry: string | null;
  client_description: string | null;
  business_problem: string | null;
  solution_delivered: string | null;
  technologies_used: string[];
  project_outcomes: string | null;
  measurable_results: string | null;
  relevant_services: string[];
  case_study_url: string | null;
  category: string | null;
};

export function CaseStudyForm({
  study,
  action,
  submitLabel,
}: {
  study?: CaseStudy;
  action: (formData: FormData) => void | Promise<void>;
  submitLabel: string;
}) {
  return (
    <form action={action} className="space-y-5">
      {study?.id && <input type="hidden" name="id" value={study.id} />}

      <Card>
        <CardHeader>
          <CardTitle>Project details</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <Field label="Project name" htmlFor="project_name">
            <Input
              id="project_name"
              name="project_name"
              defaultValue={study?.project_name ?? ""}
              required
            />
          </Field>
          <Field label="Client industry" htmlFor="client_industry">
            <Input
              id="client_industry"
              name="client_industry"
              defaultValue={study?.client_industry ?? ""}
            />
          </Field>
          <Field label="Category" htmlFor="category" hint="Used to match case studies with campaigns of the same category.">
            <Input
              id="category"
              name="category"
              defaultValue={study?.category ?? ""}
              placeholder="e.g. Web Development, Mobile, ERP, AI/ML"
            />
          </Field>
          <div className="md:col-span-2">
            <Field label="Client description" htmlFor="client_description" hint="Brief description of the client (no names if confidential).">
              <Textarea
                id="client_description"
                name="client_description"
                defaultValue={study?.client_description ?? ""}
              />
            </Field>
          </div>
          <div className="md:col-span-2">
            <Field label="Business problem" htmlFor="business_problem">
              <Textarea
                id="business_problem"
                name="business_problem"
                defaultValue={study?.business_problem ?? ""}
              />
            </Field>
          </div>
          <div className="md:col-span-2">
            <Field label="Solution delivered" htmlFor="solution_delivered">
              <Textarea
                id="solution_delivered"
                name="solution_delivered"
                defaultValue={study?.solution_delivered ?? ""}
              />
            </Field>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Technologies and services</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <Field
            label="Technologies used"
            htmlFor="technologies_used"
            hint="Separate with commas or new lines."
          >
            <Textarea
              id="technologies_used"
              name="technologies_used"
              defaultValue={study?.technologies_used?.join(", ") ?? ""}
            />
          </Field>
          <Field
            label="Relevant services"
            htmlFor="relevant_services"
            hint="Which of your services this project demonstrates."
          >
            <Textarea
              id="relevant_services"
              name="relevant_services"
              defaultValue={study?.relevant_services?.join(", ") ?? ""}
            />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Outcomes</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <Field label="Project outcomes" htmlFor="project_outcomes">
              <Textarea
                id="project_outcomes"
                name="project_outcomes"
                defaultValue={study?.project_outcomes ?? ""}
              />
            </Field>
          </div>
          <div className="md:col-span-2">
            <Field label="Measurable results" htmlFor="measurable_results" hint="Quantified impact (cost saved, revenue gained, time reduced).">
              <Textarea
                id="measurable_results"
                name="measurable_results"
                defaultValue={study?.measurable_results ?? ""}
              />
            </Field>
          </div>
          <Field label="Case study URL" htmlFor="case_study_url" hint="Link to published case study, if any.">
            <Input
              id="case_study_url"
              name="case_study_url"
              type="url"
              defaultValue={study?.case_study_url ?? ""}
              placeholder="https://"
            />
          </Field>
        </CardContent>
      </Card>

      <div className="flex justify-end gap-2">
        <Button type="submit">{submitLabel}</Button>
      </div>
    </form>
  );
}
